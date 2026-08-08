import test from 'node:test'
import assert from 'node:assert/strict'
import { createRequire } from 'node:module'

const require = createRequire(import.meta.url)
const core = require('../校园小程序前端/cloudfunctions/app_config/core.js')

test('默认配置：隐私号教程包含三大平台', () => {
  assert.equal(core.DEFAULT_CONFIG.addressPrefix, '广航北区菜鸟驿站')
  const names = core.DEFAULT_CONFIG.privacyGuide.platforms.map((p) => p.name)
  assert.deepEqual(names, ['淘宝', '拼多多', '抖音'])
  assert.ok(names.every(() => true))
})

test('normalizeConfig：缺失字段回退默认', () => {
  const cfg = core.normalizeConfig({})
  assert.equal(cfg.addressPrefix, '广航北区菜鸟驿站')
  assert.equal(cfg.privacyGuide.platforms.length, 3)
})

test('normalizeConfig：非法平台被过滤，重复平台去重', () => {
  const cfg = core.normalizeConfig({
    addressPrefix: '东区菜鸟驿站',
    privacyGuide: {
      title: 'T',
      intro: 'I',
      platforms: [
        { name: '淘宝', steps: ['a', 'b'] },
        { name: '淘宝', steps: ['重复'] },
        { name: '', steps: ['无名字'] },
        { name: '无步骤', steps: [] },
        { name: '京东', steps: ['c'] },
      ],
    },
  })
  assert.equal(cfg.addressPrefix, '东区菜鸟驿站')
  assert.equal(cfg.privacyGuide.title, 'T')
  assert.deepEqual(cfg.privacyGuide.platforms.map((p) => p.name), ['淘宝', '京东'])
  assert.deepEqual(cfg.privacyGuide.platforms[0].steps, ['a', 'b'])
})

test('generateStandardAddress：前缀 + 楼栋 + 房间', () => {
  assert.equal(core.generateStandardAddress({ prefix: '广航北区菜鸟驿站', building: '北四', room: '31X' }), '广航北区菜鸟驿站 北四 31X')
  assert.equal(core.generateStandardAddress({ prefix: '广航北区菜鸟驿站', building: '', room: '31X' }), '广航北区菜鸟驿站 31X')
  assert.equal(core.generateStandardAddress({ prefix: '  ', building: '北四', room: '31X' }), '北四 31X')
})
