"use client"

import { useCallback, useEffect, useState } from "react"
import { AnimatePresence, motion, useReducedMotion } from "motion/react"
import { usePathname } from "next/navigation"

import { GithubIcon } from "@/components/icons/github"
import { HitArea } from "@/components/site/hit-area"
import { Button } from "@/components/ui/button"
import { GITHUB_URL } from "@/lib/github"
import { UTM_PARAMS } from "@/lib/site"
import { addQueryParams } from "@/lib/url"
import { Graph, GraphBody } from "@/registry/default/graph-frame/graph-frame"
import { graphTransition } from "@/registry/default/graph-frame/graph-motion"

const PROMPT_DELAY_MS = 15_000
const DISMISS_MS = 7 * 24 * 60 * 60 * 1000
const DISMISSED_KEY = "mdxcn:subscribe-prompt-dismissed"
const SOURCE = "mdxcn"
const LATEST_ISSUE_URL = "https://www.shadcnweekly.com/issue/latest"
const X_SHADCN_LABS_URL = "https://x.com/shadcnlabs"

type Status = "idle" | "loading" | "success" | "error"

function wasRecentlyDismissed() {
  try {
    const at = Number(localStorage.getItem(DISMISSED_KEY))
    return at > 0 && Date.now() - at < DISMISS_MS
  } catch {
    return false
  }
}

function rememberDismissal() {
  try {
    localStorage.setItem(DISMISSED_KEY, String(Date.now()))
  } catch {
    // Storage can be unavailable; the prompt still closes for this visit.
  }
}

/**
 * Site-wide, non-modal Shadcn Weekly prompt in a graph frame. It slides in
 * after a short delay; only the close button or Escape dismisses it, which
 * hides it for a week. Subscribing posts to `/api/subscribe`, which forwards
 * to the central Shadcn Weekly API.
 */
function SubscribePrompt() {
  const reduce = useReducedMotion()
  const pathname = usePathname()
  const [open, setOpen] = useState(false)
  const [email, setEmail] = useState("")
  const [website, setWebsite] = useState("")
  const [status, setStatus] = useState<Status>("idle")
  const [message, setMessage] = useState("")

  const dismiss = useCallback(() => {
    rememberDismissal()
    setOpen(false)
  }, [])

  useEffect(() => {
    if (wasRecentlyDismissed()) {
      return
    }

    // Recheck at open time: another tab may have dismissed the prompt while
    // this tab's timer was pending.
    const timer = window.setTimeout(() => {
      if (!wasRecentlyDismissed()) {
        setOpen(true)
      }
    }, PROMPT_DELAY_MS)

    function onStorage(event: StorageEvent) {
      if (event.key === DISMISSED_KEY && wasRecentlyDismissed()) {
        setOpen(false)
      }
    }

    window.addEventListener("storage", onStorage)
    return () => {
      window.clearTimeout(timer)
      window.removeEventListener("storage", onStorage)
    }
  }, [])

  useEffect(() => {
    if (!open) {
      return
    }

    function onKeyDown(event: KeyboardEvent) {
      if (event.key === "Escape") {
        dismiss()
      }
    }

    window.addEventListener("keydown", onKeyDown)
    return () => window.removeEventListener("keydown", onKeyDown)
  }, [dismiss, open])

  async function handleSubmit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault()
    const value = email.trim()

    if (!value) {
      setStatus("error")
      setMessage("Enter your email address.")
      return
    }

    setStatus("loading")
    setMessage("")

    try {
      const response = await fetch("/api/subscribe", {
        body: JSON.stringify({
          email: value,
          page: pathname,
          source: SOURCE,
          website,
        }),
        headers: { "Content-Type": "application/json" },
        method: "POST",
      })
      const result = (await response.json().catch(() => null)) as {
        message?: string
      } | null
      const text = result?.message ?? "Something went wrong. Please try again."

      if (!response.ok) {
        setStatus("error")
        setMessage(text)
        return
      }

      setStatus("success")
      setMessage(text)
      setEmail("")
      rememberDismissal()
    } catch {
      setStatus("error")
      setMessage("Network error. Please try again.")
    }
  }

  return (
    <AnimatePresence>
      {open ? (
        <motion.dialog
          animate={{ opacity: 1, transform: "translateY(0px)" }}
          aria-describedby="subscribe-prompt-description"
          aria-labelledby="subscribe-prompt-title"
          className="fixed right-4 bottom-[max(1rem,env(safe-area-inset-bottom))] left-auto z-50 m-0 max-h-[calc(100dvh-2rem)] w-[calc(100vw-2rem)] max-w-none overflow-y-auto border-0 bg-transparent p-3 text-foreground sm:right-6 sm:bottom-6 sm:w-[22rem] print:hidden"
          exit={{
            opacity: 0,
            transform: "translateY(8px)",
            transition: reduce
              ? { duration: 0 }
              : { duration: 0.14, ease: [0.55, 0.085, 0.68, 0.53] },
          }}
          initial={
            reduce ? false : { opacity: 0, transform: "translateY(12px)" }
          }
          open
          transition={graphTransition(reduce)}
        >
          <Graph className="bg-background" title="Shadcn Weekly">
            <GraphBody className="relative flex flex-col gap-4">
              <button
                aria-label="Dismiss"
                className="absolute top-2 right-2 flex size-7 items-center justify-center font-mono text-graph-muted hover:text-foreground"
                onClick={dismiss}
                type="button"
              >
                <HitArea />
                [x]
              </button>

              <div className="flex flex-col gap-2 pr-8">
                <p className="text-foreground" id="subscribe-prompt-title">
                  The best of shadcn, every Monday
                </p>
                <p
                  className="text-pretty text-graph-muted"
                  id="subscribe-prompt-description"
                >
                  News, tutorials, projects, and tools from the ecosystem.
                  Free, every Monday, no spam.
                </p>
                <a
                  className="w-fit text-graph-accent underline-offset-4 hover:underline"
                  href={addQueryParams(LATEST_ISSUE_URL, UTM_PARAMS)}
                  rel="noreferrer"
                  target="_blank"
                >
                  read the latest issue ↗
                </a>
              </div>

              {status === "success" ? (
                <output className="flex flex-col gap-1 border border-dashed border-graph-frame p-3">
                  <span className="text-graph-accent">✓ check your inbox</span>
                  <span className="text-pretty text-graph-muted">
                    {message}
                  </span>
                </output>
              ) : (
                <form className="flex flex-col gap-2" onSubmit={handleSubmit}>
                  <input
                    aria-hidden="true"
                    autoComplete="off"
                    className="hidden"
                    name="website"
                    onChange={(event) => setWebsite(event.target.value)}
                    tabIndex={-1}
                    type="text"
                    value={website}
                  />
                  <div className="flex items-center gap-2">
                    <input
                      aria-invalid={status === "error"}
                      aria-label="Email address"
                      autoComplete="email"
                      className="h-8 min-w-0 flex-1 border border-dashed border-graph-frame bg-transparent px-2.5 font-mono text-sm outline-none placeholder:text-graph-muted focus-visible:border-graph-accent disabled:opacity-50 aria-invalid:border-destructive"
                      disabled={status === "loading"}
                      inputMode="email"
                      maxLength={254}
                      name="email"
                      onChange={(event) => {
                        setEmail(event.target.value)
                        if (status === "error") {
                          setStatus("idle")
                          setMessage("")
                        }
                      }}
                      placeholder="you@example.com"
                      required
                      type="email"
                      value={email}
                    />
                    <Button disabled={status === "loading"} type="submit">
                      {status === "loading" ? "joining…" : "Subscribe"}
                    </Button>
                  </div>
                  {status === "error" && message ? (
                    <p className="text-xs text-destructive" role="alert">
                      {message}
                    </p>
                  ) : null}
                </form>
              )}

              <div className="flex gap-2">
                <Button
                  className="flex-1"
                  nativeButton={false}
                  render={
                    <a
                      aria-label="Follow Shadcn Labs on X"
                      href={addQueryParams(X_SHADCN_LABS_URL, UTM_PARAMS)}
                      rel="noreferrer"
                      target="_blank"
                    >
                      follow on X
                    </a>
                  }
                  variant="outline"
                />
                <Button
                  className="flex-1"
                  nativeButton={false}
                  render={
                    <a
                      aria-label="Star mdxcn on GitHub"
                      href={addQueryParams(GITHUB_URL, UTM_PARAMS)}
                      rel="noreferrer"
                      target="_blank"
                    >
                      <GithubIcon aria-hidden="true" className="size-3.5" />
                      star
                    </a>
                  }
                  variant="outline"
                />
              </div>
            </GraphBody>
          </Graph>
        </motion.dialog>
      ) : null}
    </AnimatePresence>
  )
}

export { SubscribePrompt }
