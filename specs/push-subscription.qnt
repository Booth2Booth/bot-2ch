// -*- mode: Bluespec; -*-
/**
 * The notification button's subscription lifecycle (docs/superpowers/specs/2026-12-20-pwa-webpush-design.md §9).
 *
 * Subscribing takes two places: the browser's PushManager and the server's push_subscriptions row. Either step can
 * fail. The browser subscription is made first (it yields the endpoint the server stores); when the server then
 * refuses or fails, the browser subscription is rolled back so no half-subscribed browser is left behind.
 * Unsubscribing removes the server row first (so nothing more is pushed), then the browser subscription.
 *
 * A browser subscription can outlive its server row: the rollback or the browser step of unsubscribing may fail.
 * Such a leftover is fenced by a per-device "off" intent (localStorage) written before it can be left behind, and
 * the probe (each page load) re-registers a browser subscription only when the intent is not "off". Without the fence,
 * the probe would silently turn back on a device the user turned off.
 *
 * A register call whose answer is lost (network, 5xx) leaves it unknown whether the server stored the row. The rollback
 * then also deletes the server row first; if that delete fails too, a per-device "pending delete" marker (localStorage)
 * makes the next probe delete it before anything else, and a probe that still cannot shows the button failed and
 * pressed ("unsynced"), so a press removes the row. Without the reconcile, the device shows "off" while pushed to.
 * Only a 4xx answer is a definite refusal (no row); a 5xx may follow a committed row, so it counts as lost.
 *
 * Simplifications (not modelled): the client keeps a set of pending endpoints (one here); a storage that refuses to keep
 * the pending marker (the row then waits for push failures to drop it); a DELETE overtaking an in-flight INSERT of the
 * same endpoint; several tabs driving the same device at once.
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
 *   mise exec -- quint run specs/push-subscription.qnt --main=bugIgnoresIntent --invariant=noSilentResubscribe --max-samples 50000 --max-steps 30 # violated (bug instance)
 *   mise exec -- quint run specs/push-subscription.qnt --main=bugNoReconcile --invariant=offMeansNotOnServer --max-samples 50000 --max-steps 30 # violated (bug instance)
 *   mise exec -- quint run specs/push-subscription.qnt --main=correct --invariant=neverOn --max-samples 10000 --max-steps 20      # violated by design (witness)
 *   mise exec -- quint run specs/push-subscription.qnt --main=correct --invariant=neverLeftover --max-samples 50000 --max-steps 30 # violated by design (a leftover is reachable)
 *   mise exec -- quint run specs/push-subscription.qnt --main=correct --invariant=neverPendingShown --max-samples 50000 --max-steps 30 # violated by design (the unresolved reconcile is reachable)
 */
module pushSubscription {
  /** false models a subscribe that leaves the browser subscribed when the server step fails. */
  const ROLLBACK: bool
  /** false models a probe that re-registers every browser subscription, ignoring the "off" intent. */
  const HONOR_INTENT: bool
  /** false models a rollback that drops only the browser subscription after a register whose answer was lost. */
  const RECONCILE: bool

  var ui: str
  var phase: str
  var browserSub: bool
  var serverSub: bool
  /** The device's persisted "off" intent. */
  var intentOff: bool
  /** Ghost: the user turned this device off and has not pressed it on since. */
  var turnedOff: bool
  /** The device's persisted "pending delete" marker: a server row that may exist and must go. */
  var pending: bool

  action init = all {
    ui' = "off",
    phase' = "none",
    browserSub' = false,
    serverSub' = false,
    intentOff' = false,
    turnedOff' = false,
    pending' = false,
  }

  val SETTLED = Set("off", "on", "failedOff", "failedOn")

  action press = all {
    ui == "off" or ui == "failedOff",
    ui' = "subscribing", phase' = "browser", browserSub' = browserSub, serverSub' = serverSub,
    intentOff' = intentOff, turnedOff' = false, pending' = pending,
  }

  action browserOk = all {
    ui == "subscribing", phase == "browser",
    ui' = ui, phase' = "server", browserSub' = true, serverSub' = serverSub,
    intentOff' = intentOff, turnedOff' = turnedOff, pending' = pending,
  }

  action browserFail = all {
    ui == "subscribing", phase == "browser",
    ui' = "failedOff", phase' = "none", browserSub' = browserSub, serverSub' = serverSub,
    intentOff' = intentOff, turnedOff' = turnedOff, pending' = pending,
  }

  action serverOk = all {
    ui == "subscribing", phase == "server",
    ui' = "on", phase' = "none", browserSub' = browserSub, serverSub' = true,
    intentOff' = false, turnedOff' = turnedOff, pending' = false,
  }

  /** A 4xx: the server refused the endpoint (another account's, the cap, bad keys) and holds no row for it. */
  action serverFail = all {
    ui == "subscribing", phase == "server",
    if (ROLLBACK) all { ui' = ui, phase' = "rollback" } else all { ui' = "failedOff", phase' = "none" },
    browserSub' = browserSub, serverSub' = serverSub,
    intentOff' = intentOff, turnedOff' = turnedOff, pending' = pending,
  }

  /** No answer, or a 5xx: the server may or may not have committed the row. */
  action serverLost = all {
    ui == "subscribing", phase == "server",
    nondet stored = oneOf(Set(true, false))
    all {
      ui' = ui, phase' = if (RECONCILE) "rollbackServer" else "rollback",
      browserSub' = browserSub, serverSub' = (serverSub or stored),
      intentOff' = intentOff, turnedOff' = turnedOff, pending' = pending,
    }
  }

  action rollbackServerOk = all {
    ui == "subscribing", phase == "rollbackServer",
    ui' = ui, phase' = "rollback", browserSub' = browserSub, serverSub' = false,
    intentOff' = intentOff, turnedOff' = turnedOff, pending' = false,
  }

  /** The delete failed too: the next probe deletes the row before anything else. */
  action rollbackServerFail = all {
    ui == "subscribing", phase == "rollbackServer",
    ui' = ui, phase' = "rollback", browserSub' = browserSub, serverSub' = serverSub,
    intentOff' = intentOff, turnedOff' = turnedOff, pending' = true,
  }

  action rollback = all {
    ui == "subscribing", phase == "rollback",
    ui' = "failedOff", phase' = "none", browserSub' = false, serverSub' = serverSub,
    intentOff' = intentOff, turnedOff' = turnedOff, pending' = pending,
  }

  action pressOff = all {
    ui == "on" or ui == "failedOn",
    ui' = "unsubscribing", phase' = "serverDelete", browserSub' = browserSub, serverSub' = serverSub,
    intentOff' = intentOff, turnedOff' = turnedOff, pending' = pending,
  }

  action serverDeleteOk = all {
    ui == "unsubscribing", phase == "serverDelete",
    ui' = ui, phase' = "browserDelete", browserSub' = browserSub, serverSub' = false,
    intentOff' = true, turnedOff' = true, pending' = false,
  }

  action serverDeleteFail = all {
    ui == "unsubscribing", phase == "serverDelete",
    ui' = "failedOn", phase' = "none", browserSub' = browserSub, serverSub' = serverSub,
    intentOff' = intentOff, turnedOff' = turnedOff, pending' = pending,
  }

  /** The browser step cannot leave the server subscribed: the row is already gone. */
  action browserDelete = all {
    ui == "unsubscribing", phase == "browserDelete",
    ui' = "off", phase' = "none", browserSub' = false, serverSub' = serverSub,
    intentOff' = intentOff, turnedOff' = turnedOff, pending' = pending,
  }

  /** The rollback unsubscribe threw: the browser keeps a subscription the server does not have, fenced by the intent. */
  action rollbackFail = all {
    ui == "subscribing", phase == "rollback",
    ui' = "failedOff", phase' = "none", browserSub' = browserSub, serverSub' = serverSub,
    intentOff' = true, turnedOff' = turnedOff, pending' = pending,
  }

  /** The browser kept its subscription after the server row went: surfaced as a failed state, and fenced by the intent. */
  action browserDeleteFail = all {
    ui == "unsubscribing", phase == "browserDelete",
    ui' = "failedOff", phase' = "none", browserSub' = browserSub, serverSub' = serverSub,
    intentOff' = intentOff, turnedOff' = turnedOff, pending' = pending,
  }

  /** A page load: the button starts over from the probe. */
  action reload = all {
    phase == "none", SETTLED.contains(ui),
    ui' = "checking", phase' = if (pending) "reconcile" else "probe", browserSub' = browserSub, serverSub' = serverSub,
    intentOff' = intentOff, turnedOff' = turnedOff, pending' = pending,
  }

  action reconcileOk = all {
    ui == "checking", phase == "reconcile",
    ui' = ui, phase' = "probe", browserSub' = browserSub, serverSub' = false,
    intentOff' = intentOff, turnedOff' = turnedOff, pending' = false,
  }

  /** The row may still be there: the button shows failed and pressed, and a press deletes it. */
  action reconcileFail = all {
    ui == "checking", phase == "reconcile",
    ui' = "failedOn", phase' = "none", browserSub' = browserSub, serverSub' = serverSub,
    intentOff' = intentOff, turnedOff' = turnedOff, pending' = pending,
  }

  action probeNothing = all {
    ui == "checking", phase == "probe", not(browserSub),
    ui' = "off", phase' = "none", browserSub' = browserSub, serverSub' = serverSub,
    intentOff' = intentOff, turnedOff' = turnedOff, pending' = pending,
  }

  action probeFenced = all {
    ui == "checking", phase == "probe", browserSub, HONOR_INTENT, intentOff,
    ui' = "off", phase' = "none", browserSub' = browserSub, serverSub' = serverSub,
    intentOff' = intentOff, turnedOff' = turnedOff, pending' = pending,
  }

  action probeResync = all {
    ui == "checking", phase == "probe", browserSub, not(HONOR_INTENT and intentOff),
    ui' = ui, phase' = "resync", browserSub' = browserSub, serverSub' = serverSub,
    intentOff' = intentOff, turnedOff' = turnedOff, pending' = pending,
  }

  action resyncOk = all {
    ui == "checking", phase == "resync",
    ui' = "on", phase' = "none", browserSub' = browserSub, serverSub' = true,
    intentOff' = intentOff, turnedOff' = turnedOff, pending' = pending,
  }

  /** The server refused the endpoint (another account's, or the cap): it holds no row of ours for it. */
  action resyncRefused = all {
    ui == "checking", phase == "resync", not(serverSub),
    ui' = "off", phase' = "none", browserSub' = browserSub, serverSub' = serverSub,
    intentOff' = intentOff, turnedOff' = turnedOff, pending' = pending,
  }

  /**
   * The re-registration failed for another reason (network): whether the server still has the row is unknown, so the
   * button stays pressed and failed; pressing it removes the row and the browser subscription.
   */
  action resyncError = all {
    ui == "checking", phase == "resync",
    ui' = "failedOn", phase' = "none", browserSub' = browserSub, serverSub' = serverSub,
    intentOff' = intentOff, turnedOff' = turnedOff, pending' = pending,
  }

  action step = any {
    press, browserOk, browserFail, serverOk, serverFail, serverLost, rollbackServerOk, rollbackServerFail, rollback, rollbackFail, pressOff, serverDeleteOk, serverDeleteFail, browserDelete, browserDeleteFail,
    reload, reconcileOk, reconcileFail, probeNothing, probeFenced, probeResync, resyncOk, resyncRefused, resyncError,
  }


  /** "On" only when both places hold the subscription. */
  val onMeansBoth = ui == "on" implies (browserSub and serverSub)

  /** A failed subscribe leaves no browser subscription the server does not know, unless the "off" intent fences it. */
  val noHalfSubscription = (ui == "failedOff") implies not(browserSub and not(serverSub) and not(intentOff))

  /** A device the user turned off is not pushed to again until the user presses it on. */
  val noSilentResubscribe = turnedOff implies not(serverSub)

  /** "Off" means nothing is pushed to this browser. */
  val offMeansNotOnServer = ui == "off" implies not(serverSub)

  /** A failed subscribe that may have left a server row says so: the pending marker is set. */
  val failedOffKnowsItsRow = (ui == "failedOff" and phase == "none") implies (not(serverSub) or pending)

  val safety = onMeansBoth and noHalfSubscription and offMeansNotOnServer and noSilentResubscribe and failedOffKnowsItsRow

  val neverLeftover = not(browserSub and not(serverSub) and intentOff and phase == "none" and ui == "off")

  val neverOn = ui != "on"

  val neverPendingShown = not(ui == "failedOn" and pending and phase == "none")
}

module correct {
  import pushSubscription(ROLLBACK = true, HONOR_INTENT = true, RECONCILE = true).*
}

module bugNoRollback {
  import pushSubscription(ROLLBACK = false, HONOR_INTENT = true, RECONCILE = true).*
}

module bugIgnoresIntent {
  import pushSubscription(ROLLBACK = true, HONOR_INTENT = false, RECONCILE = true).*
}

module bugNoReconcile {
  import pushSubscription(ROLLBACK = true, HONOR_INTENT = true, RECONCILE = false).*
}
