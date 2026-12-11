export const runtime = "nodejs"
export const dynamic = "force-dynamic"

/**
 * Same-origin proxy to the central Shadcn Weekly subscribe API. The browser
 * only ever talks to mdxcn, so there is no cross-origin request to configure;
 * Kit credentials live solely on shadcnweekly.com. The JSON body is forwarded
 * untouched.
 */
const SUBSCRIBE_API_URL =
  process.env.SUBSCRIBE_API_URL ??
  "https://www.shadcnweekly.com/api/subscribe.json"

const UNAVAILABLE =
  "Subscriptions are temporarily unavailable. Please try again later."

export async function POST(request: Request) {
  let body: string
  try {
    body = await request.text()
  } catch {
    return Response.json(
      { message: "Send a JSON body with an email address." },
      { status: 400 }
    )
  }

  try {
    const response = await fetch(SUBSCRIBE_API_URL, {
      body,
      headers: { "Content-Type": "application/json" },
      method: "POST",
      signal: AbortSignal.timeout(10_000),
    })
    const text = await response.text()

    // Forward the central API's status and message (validation, already
    // subscribed, honeypot, rate limit) without exposing anything else.
    try {
      return Response.json(JSON.parse(text) as { message?: string }, {
        status: response.status,
      })
    } catch {
      console.error(`[subscribe] Upstream returned ${response.status}`)
      return Response.json({ message: UNAVAILABLE }, { status: 502 })
    }
  } catch (error) {
    console.error("[subscribe] Upstream request failed", error)
    return Response.json({ message: UNAVAILABLE }, { status: 502 })
  }
}
