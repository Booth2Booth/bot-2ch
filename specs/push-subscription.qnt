// -*- mode: Bluespec; -*-
/**
 * The notification button's subscription lifecycle (docs/superpowers/specs/2026-12-20-pwa-webpush-design.md §9).
 *
 * Subscribing takes two places: the browser's PushManager and the server's push_subscriptions row. Either step can
 * fail. The browser subscription is made first (it yields the endpoint the server stores); when the server then
 * refuses or fails, the browser subscription is rolled back so no half-subscribed browser is left behind.
 * Unsubscribing removes the server row first (so nothing more is pushed), then the browser subscription.
 *
 * Mirrors apps/web/src/features/push/machine.ts (states) and run.ts (the steps inside the subscribe / unsubscribe effects):
 *   ui "off" / "subscribing" / "on" / "unsubscribing" / "failedOff" / "failedOn" <-> PushState off / subscribing / on /
 *       unsubscribing / failed{from: 'off' | 'on'}
 *   phase <-> where run.ts is inside the effect
 *
 * Commands (from the repo root):
 *   mise exec -- quint typecheck specs/push-subscription.qnt
 *   mise exec -- quint run specs/push-subscription.qnt --main=correct --invariant=safety --max-samples 50000 --max-steps 30        # holds
 *   mise exec -- quint run specs/push-subscription.qnt --main=bugNoRollback --invariant=noHalfSubscription --max-samples 50000 --max-steps 30 # violated (bug instance)
 *   mise exec -- quint run specs/push-subscription.qnt --main=correct --invariant=neverOn --max-samples 10000 --max-steps 20      # violated by design (witness)
 */
module pushSubscription {
  /** false models a subscribe that leaves the browser subscribed when the server step fails. */
  const ROLLBACK: bool

  var ui: str
  var phase: str
  var browserSub: bool
  var serverSub: bool

  action init = all {
    ui' = "off",
    phase' = "none",
    browserSub' = false,
    serverSub' = false,
  }

  action press = all {
    ui == "off" or ui == "failedOff",
    ui' = "subscribing", phase' = "browser", browserSub' = browserSub, serverSub' = serverSub,
  }

  action browserOk = all {
    ui == "subscribing", phase == "browser",
    ui' = ui, phase' = "server", browserSub' = true, serverSub' = serverSub,
  }

  action browserFail = all {
    ui == "subscribing", phase == "browser",
    ui' = "failedOff", phase' = "none", browserSub' = browserSub, serverSub' = serverSub,
  }

  action serverOk = all {
    ui == "subscribing", phase == "server",
    ui' = "on", phase' = "none", browserSub' = browserSub, serverSub' = true,
  }

  action serverFail = all {
    ui == "subscribing", phase == "server",
    if (ROLLBACK) all { ui' = ui, phase' = "rollback" } else all { ui' = "failedOff", phase' = "none" },
    browserSub' = browserSub, serverSub' = serverSub,
  }

  action rollback = all {
    ui == "subscribing", phase == "rollback",
    ui' = "failedOff", phase' = "none", browserSub' = false, serverSub' = serverSub,
  }

  action pressOff = all {
    ui == "on" or ui == "failedOn",
    ui' = "unsubscribing", phase' = "serverDelete", browserSub' = browserSub, serverSub' = serverSub,
  }

  action serverDeleteOk = all {
    ui == "unsubscribing", phase == "serverDelete",
    ui' = ui, phase' = "browserDelete", browserSub' = browserSub, serverSub' = false,
  }

  action serverDeleteFail = all {
    ui == "unsubscribing", phase == "serverDelete",
    ui' = "failedOn", phase' = "none", browserSub' = browserSub, serverSub' = serverSub,
  }

  /** The browser step cannot leave the server subscribed: the row is already gone. */
  action browserDelete = all {
    ui == "unsubscribing", phase == "browserDelete",
    ui' = "off", phase' = "none", browserSub' = false, serverSub' = serverSub,
  }

  action step = any { press, browserOk, browserFail, serverOk, serverFail, rollback, pressOff, serverDeleteOk, serverDeleteFail, browserDelete }


  /** "On" only when both places hold the subscription. */
  val onMeansBoth = ui == "on" implies (browserSub and serverSub)

  /** A failed subscribe leaves no browser subscription the server does not know. */
  val noHalfSubscription = (ui == "failedOff") implies not(browserSub and not(serverSub))

  /** "Off" means nothing is pushed to this browser. */
  val offMeansNotOnServer = ui == "off" implies not(serverSub)

  val safety = onMeansBoth and noHalfSubscription and offMeansNotOnServer

  val neverOn = ui != "on"
}

module correct {
  import pushSubscription(ROLLBACK = true).*
}

module bugNoRollback {
  import pushSubscription(ROLLBACK = false).*
}
