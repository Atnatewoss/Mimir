# Containers

A control room for Docker, in the spirit of [oxker](https://github.com/mrjackwills/oxker):
the list, the numbers and the logs on one screen, with the handful of actions
you actually use.

The layout is two panes: the container table (name, state, CPU, memory, image)
with logs under it, and the selected container's details beside it. Narrow
terminals stack the panes instead.

## What it does

- Lists every container, running first, then by name. `a` switches between all
  and running only.
- Shows live CPU, memory, image and state per row. `docker stats --no-stream` is
  sampled while the section is visible, never in the background.
- Details for the selected container: image, ports, created date, network and
  block I/O, PID count.
- Follows the selected container's logs (`docker logs --tail 200`), refreshed
  every few seconds without timestamps — most images print their own, and
  docker's ISO prefix makes every line wrap.
- `e` opens a shell in the container as a real Workbench pane
  (`docker exec -it <name> sh`), so history, resize and scrollback work.

## Keys

| Keys | Action |
| --- | --- |
| `j` / `k`, `g` / `Shift+G` | Move, top, bottom |
| `/` | Filter by name, image, state or ID |
| `a` | All containers / running only |
| `s` | Start a stopped container, or stop a running one |
| `p` | Pause a running container, or resume a paused one |
| `R` | Restart a running container |
| `x` | Remove a stopped container (asks first) |
| `e` | Shell into a running container |
| `r` | Refresh now |
| `?` | Full key list |

## Safety

This is the one section that changes things, so the rules are explicit:

- **Nothing is forced.** Removal uses `docker rm` without `-f`. A running
  container must be stopped first, and removal needs a second `y`.
- **No bulk operations.** No prune, no "remove all", no image or volume
  deletion. Those stay in the shell where you can see the full command.
- **No hidden polling.** The list and logs stop when you leave the section.
- **The CLI is the interface.** Mimir does not parse the Docker socket; it runs
  the same `docker` you do, so `DOCKER_HOST`, contexts and rootless setups keep
  working. Podman's Docker-compatible service works the same way.

## Requirements

`docker` on `PATH` and a reachable daemon. If either is missing, the section
says exactly that — "not found on PATH" versus "cannot connect" — and `r`
retries after you fix it.

## What it is not

Not a Docker Desktop replacement yet: images, volumes, networks, Compose
projects and builds are not exposed. It covers the inspect-and-poke loop
(what is running, why did it die, restart it, look at the logs) and leaves
everything declarative to `docker compose`.
