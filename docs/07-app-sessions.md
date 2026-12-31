# App sessions: controlling desktop apps that keep running

Status (2026-12-31): steps 1 to 3 are implemented for PlayWin, tested with a fake Electron app, not yet with a signed-in PlayWin. Writing settings is not implemented.

## Requirements from the user

- After a setup job, the app keeps running. The agent does not close it.
- Settings may be changed while the app is running and betting.
- This applies to every controlled app, not only PlayWin. PlayWin is the first one.

## Problem with the current tasks

- (Fixed for PlayWin) Each task opens the app, works, and closes it. If the app is already open, the task returns `needs_human`. With an app that keeps running, every second job would be refused.
- (Fixed) The agent ran jobs in parallel by **task type** (`runningTypes` in `apps/agent/src/agent.js`). Two different task types for the same app could run at the same time and disturb each other.

## Design

One shared session layer, plus one small adapter per app.

| Part | Responsibility |
| --- | --- |
| Session layer (shared) | One job at a time per app, open or attach, remember the app the agent opened, bring the app to a known screen, read back, report |
| App adapter | Locate, launch, attach, detect sign-in state and dialogs, go to a screen, read and write settings |

App state when a job arrives:

| State | Action |
| --- | --- |
| Not running | Open, sign in, work, leave it running |
| Running, opened by the agent | Attach, go to the needed screen, work, leave it running |
| Running, opened by a person | Attach. An Electron app must open its own control port, see below. Without a port: `needs_human` |
| Signed out | Sign in again, then work |
| Unknown dialog open | `needs_human`, touch nothing |

Rules for every settings job:

1. Never rely on the tab that happens to be visible. Go to the target screen first.
2. Read the current values first and keep them in the job result.
3. Change only the values that differ from the approved plan.
4. Read everything back and compare. Report each mismatch by field.
5. If a write stops halfway, try to restore the previous values, read back again, and return `needs_human`.
6. When a range changes, choose the write order so that "from" never exceeds "to" in between.
7. Never close an app that was already signed in before the job, unless quitting is the purpose of the task (SpeedWin, user's decision).

## Electron apps: the app opens its own control port

Decided with the user, who builds these apps (2026-12-31). Every Electron app carries the same code in its main process, before the app is ready:

```ts
if (!app.commandLine.hasSwitch('remote-debugging-port')) {
  app.commandLine.appendSwitch('remote-debugging-port', '0')
  app.commandLine.appendSwitch('remote-debugging-address', '127.0.0.1')
}
```

Port 0 lets Windows pick a free port, so apps never collide and no port table is needed. The agent finds the process by file path, then the 127.0.0.1 port it listens on (`electron-attach.js`). Nothing about the session has to be stored.

For PlayWin the code is in the `agent-control` branch of `playwin-desktop-app-internal`. The agent calls the same IPC channels as the PlayWin screens, so the visible tab does not matter.

The agent starts the app outside its own process tree. The supervisor kills that tree when the agent hangs, and the app must survive.

A new app needs: `app` on its tasks (the lock), and a spec like `speedwin-app.js` (name, file names, how to locate it). The shared parts are `electron-locate.js`, `electron-attach.js`, `electron-driver.js` and `electron-session.js`. SpeedWin-Internal and SpeedWin use the shared sign-in and quit task (`electron-login-quit.js`).

## PlayWin facts to respect when writing settings

- The local database is wiped at every start; settings come back from the PlayWin server at sign-in. A change must reach the server.
- With the game type scheduler on, the app rewrites the last saved general settings every 40 seconds. Send the full set through `SaveSettingWindow`, never a partial one.
- `SaveBetFixedAmountValue` does not push to the server by itself.
- Save channels return nothing: read back to verify.
- Queued tickets keep the old bet amount. Changing the game type clears the per-match limit counters.
- A settings screen that is already open keeps the old values and would overwrite the new ones if saved.

## Risks to check on a real machine

- An Electron app started with a debugging port can be controlled by any program on that machine while it runs. The port only listens on 127.0.0.1.
- Whether the app keeps running when the agent window is closed or updated.
- Whether settings apply at once or need a Save button, and how the app behaves between two writes while betting.

## Order of work

1. Lock by app instead of by task type. Done.
2. Session layer with the PlayWin adapter: keep running and attach again. Done.
3. Read PlayWin settings. Done. Comparing with the plan is not.
4. Write settings on one test machine.
5. Move RunningWin2 to the same layer, then add other apps.
