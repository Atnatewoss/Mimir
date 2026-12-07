---
title: "System"
description: "Mimir's System view: health thresholds, /proc and /sys device data, load, top tasks, disk space, weather and the process table."
---

# System view

System is the ambient section, one keystroke from anywhere: what the machine
is, how hard it is working, and whether anything is already in trouble. It owns
the only rail in the app: Overview, Processes, Containers and Network.

![System overview: identity, health bars and device data](/shots/system.svg)

## Health colors

Colors describe severity, and they mean the same thing in every theme. The
number and the bar stay visible next to the color, so the reading does not
depend on seeing the hue.

| Level | Color | Label |
| --- | --- | --- |
| Inside normal range | green | `good` |
| Worth a glance | yellow | `elevated` |
| Genuinely busy | orange | `high` |
| Needs attention now | red | `critical` |

The thresholds are data in `src/services/system/health.ts`:

| Metric | Elevated | High | Critical |
| --- | --- | --- | --- |
| CPU | 60% | 80% | 95% |
| Memory | 65% | 80% | 92% |
| Swap | 5% | 25% | 60% |
| Disk | 70% | 85% | 94% |
| Temperature | 65°C | 80°C | 90°C |
| Load (per core) | 70% | 100% | 150% |

Battery is inverted, because the concerning direction is down: warning at 40%
or less, high at 20%, critical at 10% - and only while discharging. A plugged-in
battery at 8% is charging, not failing.

Swap is deliberately strict. Any meaningful swap use means the machine already
ran out of RAM, so 5% is already `elevated` rather than "fine".

## What is shown

- **Health** - CPU, memory, swap, the `/` filesystem, CPU temperature when the
  kernel exposes it, and battery state.
- **Device** - vendor and model, board, CPU model and core count, kernel,
  session type and shell. These come from `/proc` and `/sys`, not from a
  third-party tool.
- **Load** - 1/5/15-minute averages with the 1-minute figure as a percentage of
  all cores, plus a process count.
- **Top tasks** - the five largest processes by resident memory, with a hint
  that `p` opens the full table.
- **Other disks** - every mounted filesystem except `/`, with the same health
  colors.
- **Weather** - current conditions and a two-day forecast for a configured
  location.

At narrow widths the two-column layout collapses to one column; the view never
scrolls horizontally.

## Weather location

Press `l`, type a place (`Kolobo, Ethiopia`, a city name, a postcode), and press
Enter. With no location saved, Mimir makes no weather request and shows a
one-line hint instead of resolving your position from the network. The location
is stored under `$XDG_CONFIG_HOME/mimir/weather.json`; weather is cached for ten
minutes and only refreshed while System is visible. If `wttr.in` is unreachable
the panel says so and the rest of the section keeps working.

## Processes

`p` (or the Processes rail entry) opens the task manager:

- Two `/proc` samples one second apart, so CPU percentages are real shares
  rather than lifetime averages.
- 346 tasks and 1570 threads on a 12-core laptop are normal; the header shows
  both counts.
- `s` cycles sort (CPU, memory, name, PID), `/` filters by name, command, PID or
  user, `r` samples again.
- Memory is resident size; state is the kernel's one-letter state expanded
  (`running`, `sleep`, `disk wait`, `zombie`, …).
- The table is read-only. Mimir never sends a signal, so a stray keystroke
  cannot kill work.

The full command line of the selected process is shown at the bottom, clipped
to the terminal width.

![The process table, sorted by CPU share](/shots/processes.svg)

## Network

`n` opens the network section: interfaces and addresses, the default route, DNS
resolvers, and current throughput sampled while the section is visible.

![Network: interfaces, addresses and live throughput](/shots/network.svg)
