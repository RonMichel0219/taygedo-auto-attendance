export interface NotificationPayload {
  urls: string[]
  title: string
  content: string
  fetch?: typeof fetch
}

export interface NotificationSendError {
  url: string
  error: string
}

export async function sendNotification(payload: NotificationPayload): Promise<NotificationSendError[]> {
  const fetchImpl = payload.fetch ?? fetch
  const errors: NotificationSendError[] = []
  for (const url of payload.urls) {
    const maxTarget = parseServerChanMaxUrl(url)
    const displayUrl = maxTarget?.endpoint ?? url
    try {
      if (maxTarget) {
        await sendServerChanMax(fetchImpl, maxTarget, payload)
        continue
      }

      if (isServerChanUrl(url)) {
        await assertNotificationResponse(fetchImpl(url, {
          method: 'POST',
          headers: {
            'Content-Type': 'application/x-www-form-urlencoded;charset=UTF-8',
          },
          body: new URLSearchParams({
            title: payload.title,
            desp: payload.content,
          }).toString(),
        }))
        continue
      }

      await assertNotificationResponse(fetchImpl(url, createJsonRequest(payload)))
    }
    catch (error) {
      const message = error instanceof Error ? error.message : String(error)
      // 绝不能把带 fragment 的 Server酱 Max key 写进日志或结果。
      console.error(`通知发送失败：${displayUrl}，原因：${message}`)
      errors.push({ url: displayUrl, error: message })
    }
  }
  return errors
}

interface ServerChanMaxTarget {
  endpoint: string
  sendKey: string
}

function parseServerChanMaxUrl(url: string): ServerChanMaxTarget | undefined {
  let parsedUrl: URL
  try {
    parsedUrl = new URL(url)
  }
  catch {
    return undefined
  }
  if (parsedUrl.protocol !== 'https:' || parsedUrl.pathname !== '/v1/send') {
    return undefined
  }
  const match = /^scx-([1-9][0-9]{0,19})-([A-Za-z0-9]+)$/.exec(parsedUrl.hash.slice(1))
  if (!match || parsedUrl.hostname !== `${match[1]}.max.ft07.com`) {
    return undefined
  }
  return {
    endpoint: `https://${parsedUrl.hostname}${parsedUrl.pathname}`,
    sendKey: match[0],
  }
}

async function sendServerChanMax(
  fetchImpl: typeof fetch,
  target: ServerChanMaxTarget,
  payload: NotificationPayload,
): Promise<void> {
  const response = await fetchImpl(target.endpoint, {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${target.sendKey}`,
      'Content-Type': 'application/json; charset=utf-8',
    },
    body: JSON.stringify({
      title: payload.title,
      desp: payload.content,
    }),
  })
  if (!response.ok) {
    throw new Error(`HTTP 状态码 ${response.status}`)
  }

  let data: unknown
  try {
    data = await response.json()
  }
  catch {
    throw new Error('Server酱 Max 返回非 JSON')
  }
  const body = typeof data === 'object' && data !== null ? data as Record<string, unknown> : {}
  const messageId = body.message_id ?? body.pushid
  const rejected = Boolean(body.error) || (body.code !== undefined && body.code !== 0 && body.code !== '0')
  if (rejected || typeof messageId !== 'string' || !messageId.trim()) {
    const reason = body.error ?? body.code ?? body.message ?? '响应缺少 message_id'
    throw new Error(`Server酱 Max 拒绝推送：${String(reason)}`)
  }
}

async function assertNotificationResponse(responsePromise: Promise<Response>): Promise<void> {
  const response = await responsePromise
  if (!response.ok) {
    throw new Error(`HTTP 状态码 ${response.status}`)
  }
}

function isServerChanUrl(url: string): boolean {
  try {
    const parsedUrl = new URL(url)
    return parsedUrl.hostname === 'sctapi.ftqq.com' && parsedUrl.pathname.endsWith('.send')
  }
  catch {
    return false
  }
}

function createJsonRequest(payload: NotificationPayload): RequestInit {
  return {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({
      title: payload.title,
      content: payload.content,
    }),
  }
}
