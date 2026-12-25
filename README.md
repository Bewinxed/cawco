# Caw&Co

Caw&Co (CawCo in the product) is the agent canvas for any work, anywhere, in any harness: self-hosted, for one operator managing their own machines. Its browser dashboard shows which sessions need attention across machines and projects, so you can approve permissions, redirect work, or stop a session without opening every terminal. A daemon runs on each machine and connects to your hub.

## Install

Run this on the machine that will host your hub:

```sh
curl -fsSL https://cawco.dev/install.sh | sh
```

The installer downloads the signed release, checks it, and sets up the hub, dashboard, machine daemon and session keeper as services of your own user. Linux needs systemd; macOS needs a logged-in desktop session. On Linux it may ask for your password once, so the services keep running after you log out. If no agent is installed, it offers Claude Code.

Updates install by themselves when the machine is idle. To install them yourself instead, put `CAWCO_AUTO_UPDATE=0` before `sh`.

## After install

CawCo opens in your browser at <http://localhost:3455>, already let in. Any other browser needs a link: run `cawco open` for one that works once, or approve the code the browser shows from one that is in.

A new install answers this computer only. To use CawCo from another device, open Configure › Devices and choose Open to your network; each device then shows a code for you to approve. Installed over SSH or on a machine with no screen, CawCo answers the network from the start, and the installer prints a link for your first browser.

On every other computer running CawCo, <http://localhost:3455> is the same dashboard: its agent carries it to the hub. From a device without CawCo, once the hub is open to your network, use the hub machine's name or address on the same port, such as <http://cawco.local:3455>. Previews at localhost run in their own process on Chrome, Edge and Brave.

On a tailnet, turn on HTTPS Certificates on Tailscale's [DNS page](https://console.tailscale.com/admin/dns), and give your user Tailscale's certificate once with `sudo tailscale set --operator=$USER` on the hub machine. The hub then serves the dashboard and every preview at `https://<machine>.<tailnet>.ts.net:<port>` on its tailnet address, so every device on the tailnet opens a secure context. The LAN address, `cawco.local` and localhost keep plain http on the same ports; the plain tailnet IP stops answering. Until both steps are done, Caw's Needs you shows the next one.

Add a project from the projects rail: name it, choose a machine, and pick its directory. Open the project and start a session with an instruction, or start empty. Review the machine, harness, model, permission mode, rules, and tools before starting. The session's transcript opens as it starts; when it needs permission, read the request and approve or deny it there.

## What it works with

CawCo runs Claude Code, OpenCode, and pi sessions. Claude sessions use the Claude Code installed on each machine, the `claude` on the daemon's PATH; CawCo ships none of its own. Install it with `curl -fsSL https://claude.ai/install.sh | bash` ([Claude Code setup](https://code.claude.com/docs/en/setup)). Keep the hub on your own trusted network or tailnet. Never expose it publicly or port-forward it: whoever a paired browser belongs to can operate the fleet. A hub installed with 0.1.13 or earlier lets in every device on its network until you turn on Require paired devices in Configure › Devices.

## Development

With Git, Bun, and Node.js available, clone the workspace and install its dependencies:

```sh
git clone --depth 1 https://github.com/Bewinxed/cawco.git cawco
cd cawco
bun install --frozen-lockfile
```

Use a machine without an installed CawCo stack running, or stop that stack first to avoid service port conflicts. Start the process keeper in one terminal:

```sh
bun run --filter '@cawco/sessiond' start
```

In another terminal at the repository root, start the hub, machine daemon, and dashboard in development mode. The dashboard's dev server talks only to the hub named in `CAWCO_DEV_HUB_URL`; without it, every request that needs the hub is refused:

```sh
CAWCO_DEV_HUB_URL=http://localhost:3456 bun run dev:all
```

Open the dashboard URL Vite prints, normally <http://localhost:3455>.

Build and check the workspace with:

```sh
bun run build
bun run check
```

`bun run check` (scripts/check.ts) is the repository's one check: Golar's
type check over the project references, Golar's lint rules and Biome over
the files a change reaches, the house checks whose inputs changed, and
`bun fmt --check`. `bun run check --all` checks the whole tree.
`bun run typecheck` is its type check alone, over every project.

## Licence

Caw&Co is source available, not open source. The code is under the Apache License 2.0 with the Commons Clause: you may read it, fork it and change it for free. You may not sell it, and that includes paid hosting or support whose value comes from it. See LICENSE and NOTICE.

<https://cawco.dev>
