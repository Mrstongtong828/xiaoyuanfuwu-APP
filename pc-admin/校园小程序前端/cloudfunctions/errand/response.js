// 云函数统一响应格式
function success(data = null, message = '操作成功') {
  return {
    success: true,
    data,
    message
  }
}

function fail(message = '操作失败', code = -1) {
  return {
    success: false,
    data: null,
    message,
    code
  }
}

module.exports = { success, fail }
