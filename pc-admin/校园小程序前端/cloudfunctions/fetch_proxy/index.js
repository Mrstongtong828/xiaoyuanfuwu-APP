// cloudfunctions/fetch_proxy/index.js
// 第三方驿站抓取云函数（入口）
// ---------------------------------------------------------------
// 职责：
//   1. fetch（默认）：按 stationId + phoneSuffix 抓取取件码，归一化写入 pickup 集合
//   2. verify（action='verify'）：供 credential_keeper 定时调用，验证指定凭证是否有效
// 核心逻辑（加密、请求、解析、归一化、CookieManager）在 core.js，便于本地单测。
//
// 环境变量：
//   - COOKIE_ENCRYPTION_KEY：Cookie 加密密钥（32字节 hex）【必配】
//   - FETCH_TIMEOUT_MS：请求超时时间（默认 10000）
//   - FETCH_CACHE_DAYS：抓取数据缓存天数（默认 7）
//   - FETCH_STATION_URL：第三方驿站接口地址（可选，优先取 stations 集合 fetchUrl）
//   - TEST_PHONE_SUFFIX：verify 默认测试手机尾号（默认 0000）
//   - FETCH_MOCK：'1' 时返回模拟数据（联调用，勿在生产开启）
// ---------------------------------------------------------------

const cloud = require('wx-server-sdk')
const { success, fail } = require('./response')
const {
  CookieManager,
  FetchExecutor,
  normalizePackage,
  writeFetchLog,
  getStationFetchConfig,
  mockFetchPackages,
  addRandomDelay,
  DEFAULT_CACHE_DAYS,
} = require('./core')

cloud.init({ env: cloud.DYNAMIC_CURRENT_ENV })
const db = cloud.database()
const COLLECTION_PICKUP = 'pickup'

function isMockEnabled(stationConfig) {
  return (stationConfig && stationConfig.fetchMock === true) || String(process.env.FETCH_MOCK || '') === '1'
}

// 抓取结果写入 pickup 集合：有运单号用确定性 _id（按运单号去重/刷新），无运单号直接追加
async function writePickupRecords(packages, phoneSuffix, stationId, credId) {
  const cacheDays = Number(process.env.FETCH_CACHE_DAYS) || DEFAULT_CACHE_DAYS
  const now = new Date()
  for (const pkg of packages) {
    const normalized = normalizePackage(pkg, { phoneSuffix, stationId, credId, cacheDays, now })
    const docId = normalized.mailNo ? `fetch_${normalized.mailNo}` : null
    if (docId) {
      await db.collection(COLLECTION_PICKUP).doc(docId).set({ data: normalized })
    } else {
      await db.collection(COLLECTION_PICKUP).add({ data: normalized })
    }
  }
}

// 默认抓取流程（pickup.fetchQuery 委托）
async function handleFetch({ stationId, phoneSuffix }) {
  if (!stationId) return fail('缺少驿站 ID')
  if (!phoneSuffix || !/^\d{4}$/.test(phoneSuffix)) {
    return fail('请输入手机号后 4 位')
  }

  const cookieMgr = new CookieManager(db, stationId)
  let cred
  try {
    cred = await cookieMgr.acquire()
  } catch (err) {
    return fail('当前站点暂不可用，请稍后重试')
  }

  const stationConfig = (await getStationFetchConfig(db, stationId)) || {}
  const mock = isMockEnabled(stationConfig)
  const executor = new FetchExecutor(cookieMgr)
  const startedAt = Date.now()

  try {
    if (!mock) await addRandomDelay(500, 1500) // 防风控：随机延迟（兼顾用户体验）
    const packages = mock
      ? mockFetchPackages(phoneSuffix)
      : await executor.fetchPackage(phoneSuffix, cred, stationConfig)
    await cookieMgr.reportUsage(cred._id, true)

    // 写入 pickup 集合（带来源标记）
    await writePickupRecords(packages, phoneSuffix, stationId, cred._id)

    // 写入抓取日志
    await writeFetchLog(db, {
      stationId,
      credentialId: cred._id,
      input: phoneSuffix,
      status: 'success',
      durationMs: Date.now() - startedAt,
      resultCount: packages.length,
    })

    return success(packages, `成功抓取 ${packages.length} 条记录`)
  } catch (err) {
    await cookieMgr.reportUsage(cred._id, false, err.message)

    await writeFetchLog(db, {
      stationId,
      credentialId: cred._id,
      input: phoneSuffix,
      status: 'fail',
      durationMs: Date.now() - startedAt,
      resultCount: 0,
      errorMessage: err.message,
    })

    return fail(`查询失败：${err.message}`)
  }
}

// 凭证验证流程（credential_keeper 定时调用）
// 不做凭证使用上报、不写 pickup 集合；valid=false 通过 success 返回，便于区分"凭证无效"与"服务错误"
async function handleVerify({ stationId, phoneSuffix, credentialId }) {
  if (!stationId) return fail('缺少驿站 ID')

  const cookieMgr = new CookieManager(db, stationId)
  let cred = null
  if (credentialId) {
    cred = await cookieMgr.getById(credentialId)
    if (!cred) return fail('凭证不存在')
  } else {
    try {
      cred = await cookieMgr.acquire()
    } catch (err) {
      return fail('无可用凭证')
    }
  }

  const stationConfig = (await getStationFetchConfig(db, stationId)) || {}
  const mock = isMockEnabled(stationConfig)
  const testSuffix = phoneSuffix || String(process.env.TEST_PHONE_SUFFIX || '').trim() || '0000'
  if (!/^\d{4}$/.test(testSuffix)) return fail('测试尾号无效')

  const executor = new FetchExecutor(cookieMgr)
  const startedAt = Date.now()

  try {
    if (!mock) await addRandomDelay(200, 800) // 验证请求用更短延迟，控制定时任务整体耗时
    const packages = mock
      ? mockFetchPackages(testSuffix)
      : await executor.fetchPackage(testSuffix, cred, stationConfig)

    await writeFetchLog(db, {
      stationId,
      credentialId: cred._id,
      action: 'verify',
      input: testSuffix,
      status: 'success',
      durationMs: Date.now() - startedAt,
      resultCount: packages.length,
    })

    return success({ valid: true, stationId, credentialId: cred._id, resultCount: packages.length }, '凭证有效')
  } catch (err) {
    await writeFetchLog(db, {
      stationId,
      credentialId: cred._id,
      action: 'verify',
      input: testSuffix,
      status: 'fail',
      durationMs: Date.now() - startedAt,
      resultCount: 0,
      errorMessage: err.message,
    })

    return success({ valid: false, stationId, credentialId: cred._id, reason: err.message }, '凭证验证失败')
  }
}

exports.main = async (event, context) => {
  const { action, stationId, phoneSuffix, credentialId } = event || {}

  try {
    if (action === 'verify') {
      return await handleVerify({ stationId, phoneSuffix, credentialId })
    }
    return await handleFetch({ stationId, phoneSuffix })
  } catch (err) {
    console.error('[fetch_proxy] 错误:', err)
    return fail(err.message || '服务器错误')
  }
}
