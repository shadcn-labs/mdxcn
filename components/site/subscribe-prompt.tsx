"use client"

import { useCallback, useEffect, useRef, useState } from "react"
import { AnimatePresence, motion, useReducedMotion } from "motion/react"
import type { Variants } from "motion/react"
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
type View = "main" | "weekly"

/** Strong ease-out: starts fast, so the interface answers immediately. */
const easeOut = [0.23, 1, 0.32, 1] as const

/*
 * How the views swap: clicks slide in the direction of travel, reduced motion
 * only fades, and keyboard (Escape, Enter/Space) swaps instantly. Movement is
 * a transform, so it runs on the compositor, and a 2px blur blends the
 * overlapping views into one motion. Exits are faster than entries.
 */
type ViewMode = "slide" | "fade" | "instant"
interface ViewCustom {
  direction: number
  mode: ViewMode
}

const viewVariants: Variants = {
  center: ({ mode }: ViewCustom) => ({
    filter: "blur(0px)",
    opacity: 1,
    transform: "translateX(0px)",
    transition:
      mode === "slide"
        ? { duration: 0.28, ease: easeOut }
        : { duration: mode === "fade" ? 0.15 : 0 },
  }),
  enter: ({ direction, mode }: ViewCustom) =>
    mode === "slide"
      ? {
          filter: "blur(2px)",
          opacity: 0,
          transform: `translateX(${direction * 40}px)`,
        }
      : { filter: "blur(0px)", opacity: 0, transform: "translateX(0px)" },
  exit: ({ direction, mode }: ViewCustom) =>
    mode === "slide"
      ? {
          filter: "blur(2px)",
          opacity: 0,
          transform: `translateX(${direction * -40}px)`,
          transition: { duration: 0.15, ease: easeOut },
        }
      : { opacity: 0, transition: { duration: mode === "fade" ? 0.1 : 0 } },
}

/*
 * The confirmation replaces the form (and its focused Subscribe button), so it
 * takes focus itself whenever it appears: screen readers announce it and the
 * next Tab reaches "Read the latest issue". A stable function, so React calls
 * it on mount only, not on every render.
 */
const focusOnMount = (node: HTMLElement | null) => {
  node?.focus({ preventScroll: true })
}

const cornerButton =
  "absolute top-2 z-10 flex size-7 items-center justify-center font-mono text-graph-muted hover:text-foreground"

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
 * Site-wide, non-modal "Liking mdxcn so far?" prompt in a graph frame. It
 * slides in after a short delay. The main view puts the project first (star
 * the repo, follow Shadcn Labs on X) with a Shadcn Weekly row below; the row
 * moves the whole prompt to a signup view, and back returns. Only the close
 * button or Escape on the main view dismisses it, which hides it for a week.
 * Subscribing posts to `/api/subscribe`, which forwards to the central Shadcn
 * Weekly API.
 */
function SubscribePrompt() {
  const reduce = useReducedMotion()
  const pathname = usePathname()
  const [open, setOpen] = useState(false)
  const [view, setView] = useState<View>("main")
  const [direction, setDirection] = useState(1)
  const [viewMode, setViewMode] = useState<ViewMode>("slide")
  /* going back returns focus to the row that opened the signup */
  const [weeklyRow, setWeeklyRow] = useState<HTMLButtonElement | null>(null)
  const returnFocus = useRef(false)
  /* the signup view is held at the main view's height, so the frame never resizes */
  const [mainView, setMainView] = useState<HTMLDivElement | null>(null)
  const [mainHeight, setMainHeight] = useState<number>()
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

  /* `fromKeyboard`: Escape, or a click whose `detail` is 0 (Enter/Space) */
  function viewModeFor(fromKeyboard: boolean): ViewMode {
    if (fromKeyboard) {
      return "instant"
    }
    return reduce ? "fade" : "slide"
  }

  function showWeekly(fromKeyboard = false) {
    setDirection(1)
    setViewMode(viewModeFor(fromKeyboard))
    setView("weekly")
  }

  function showMain(fromKeyboard = false) {
    setDirection(-1)
    setViewMode(viewModeFor(fromKeyboard))
    returnFocus.current = true
    setView("main")
    if (status === "error") {
      setStatus("idle")
      setMessage("")
    }
  }

  useEffect(() => {
    if (weeklyRow && returnFocus.current) {
      returnFocus.current = false
      weeklyRow.focus({ preventScroll: true })
    }
  }, [weeklyRow])

  useEffect(() => {
    if (!mainView) {
      return
    }
    const observer = new ResizeObserver(([entry]) => {
      if (entry) {
        setMainHeight(entry.borderBoxSize[0]?.blockSize)
      }
    })
    observer.observe(mainView)
    return () => observer.disconnect()
  }, [mainView])

  useEffect(() => {
    if (!open) {
      return
    }

    function onKeyDown(event: KeyboardEvent) {
      if (event.key !== "Escape") {
        return
      }
      if (view === "weekly") {
        showMain(true)
      } else {
        dismiss()
      }
    }

    window.addEventListener("keydown", onKeyDown)
    return () => window.removeEventListener("keydown", onKeyDown)
  })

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

  const main = (
    <div className="flex flex-col gap-4" ref={setMainView}>
      <div className="flex flex-col gap-2 pr-8">
        <p className="text-foreground" id="subscribe-prompt-title">
          Liking mdxcn so far?
        </p>
        <p
          className="text-pretty text-graph-muted"
          id="subscribe-prompt-description"
        >
          Star the repo and follow Shadcn Labs on X for new components and
          releases.
        </p>
      </div>

      <div className="grid grid-cols-2 gap-2">
        <Button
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
        />
        <Button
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
      </div>

      <button
        className="group flex w-full items-center gap-3 border border-dashed border-graph-frame p-3 text-left transition-[border-color,scale] duration-150 ease-out outline-none hover:border-graph-accent focus-visible:border-graph-accent active:scale-[0.97]"
        onClick={(event) => showWeekly(event.detail === 0)}
        ref={setWeeklyRow}
        type="button"
      >
        <span className="flex min-w-0 flex-1 flex-col gap-0.5">
          <span className="text-graph-accent">get shadcn weekly</span>
          <span className="text-pretty text-graph-muted">
            The best of shadcn, every Monday
          </span>
        </span>
        <span
          aria-hidden="true"
          className="font-mono text-graph-muted group-hover:text-graph-accent"
        >
          →
        </span>
      </button>
    </div>
  )

  const weekly = (
    <div className="flex flex-col gap-4" style={{ minHeight: mainHeight }}>
      {status === "success" ? (
        /* the confirmation takes over the view, centred in the space the form used */
        <div className="flex flex-1 flex-col items-center justify-center gap-4 text-center">
          <span aria-hidden="true" className="font-mono text-graph-accent">
            [✓]
          </span>
          <output className="flex flex-col gap-2">
            <span
              className="text-foreground outline-none"
              id="subscribe-prompt-title"
              ref={focusOnMount}
              tabIndex={-1}
            >
              Thanks for subscribing!
            </span>
            <span
              className="text-balance text-graph-muted"
              id="subscribe-prompt-description"
            >
              We&apos;ve sent you an email to{" "}
              <strong className="font-normal text-foreground">
                confirm your address
              </strong>
              . If you don&apos;t see it, check your spam.
            </span>
          </output>
          <Button
            className="w-full"
            nativeButton={false}
            render={
              <a
                href={addQueryParams(LATEST_ISSUE_URL, UTM_PARAMS)}
                rel="noreferrer"
                target="_blank"
              >
                read the latest issue ↗
              </a>
            }
            variant="outline"
          />
        </div>
      ) : (
        <>
          <div className="flex flex-col gap-2 pl-8 pr-8">
            <p className="text-foreground" id="subscribe-prompt-title">
              The best of shadcn, every Monday
            </p>
            <p
              className="text-pretty text-graph-muted"
              id="subscribe-prompt-description"
            >
              News, tutorials and tools from the ecosystem. See the{" "}
              <a
                className="text-graph-accent underline-offset-4 hover:underline"
                href={addQueryParams(LATEST_ISSUE_URL, UTM_PARAMS)}
                rel="noreferrer"
                target="_blank"
              >
                latest issue
              </a>
              .
            </p>
          </div>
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
            <input
              aria-invalid={status === "error"}
              aria-label="Email address for Shadcn Weekly"
              autoComplete="email"
              autoFocus
              className="h-9 w-full min-w-0 border border-dashed border-graph-frame bg-transparent px-2.5 font-mono text-sm outline-none placeholder:text-graph-muted focus-visible:border-graph-accent disabled:opacity-50 aria-invalid:border-destructive"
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
              /* the browser's own validation blocked the submit: outline the field in red too */
              onInvalid={() => {
                setStatus("error")
                setMessage("")
              }}
              placeholder="you@example.com"
              required
              type="email"
              value={email}
            />
            <Button
              className="w-full"
              disabled={status === "loading"}
              type="submit"
            >
              {status === "loading" ? "subscribing…" : "Subscribe"}
            </Button>
            {/* the central API's message (already subscribed, rate limited) takes the helper's place */}
            {status === "error" && message ? (
              <p className="text-center text-xs text-destructive" role="alert">
                {message}
              </p>
            ) : (
              <p className="text-center text-xs text-graph-muted">
                free, no spam, unsubscribe anytime.
              </p>
            )}
          </form>
        </>
      )}
    </div>
  )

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
          <Graph
            className="bg-background"
            title={view === "main" ? "mdxcn" : "Shadcn Weekly"}
          >
            <GraphBody className="relative">
              {view === "weekly" ? (
                <button
                  aria-label="Back"
                  className={`${cornerButton} left-2`}
                  onClick={(event) => showMain(event.detail === 0)}
                  type="button"
                >
                  <HitArea />
                  [←]
                </button>
              ) : null}
              <button
                aria-label="Dismiss"
                className={`${cornerButton} right-2`}
                onClick={dismiss}
                type="button"
              >
                <HitArea />
                [x]
              </button>

              <div className="relative overflow-hidden">
                <AnimatePresence
                  custom={{ direction, mode: viewMode }}
                  initial={false}
                  mode="popLayout"
                >
                  <motion.div
                    animate="center"
                    custom={{ direction, mode: viewMode }}
                    exit="exit"
                    initial="enter"
                    key={view}
                    variants={viewVariants}
                  >
                    {view === "main" ? main : weekly}
                  </motion.div>
                </AnimatePresence>
              </div>
            </GraphBody>
          </Graph>
        </motion.dialog>
      ) : null}
    </AnimatePresence>
  )
}

export { SubscribePrompt }
