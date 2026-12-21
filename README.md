# wayfinder

wayfinder brings an interactive canvas, a personal library and a workshop into Paseo. The workshop holds worlds, trials, memos and versions. The journal records observations separately from decisions. The library belongs to the canvas and is also a point of the wayfinder star and a workspace panel.

wayfinder adapts [anh-chu/paseo-plugin-genui](https://github.com/anh-chu/paseo-plugin-genui) with changes to the canvas, private library, offline runtime, workshop integration and agent tools. See [LICENSE](LICENSE) and [NOTICE](NOTICE).

## Build

Use Node 22.18 or newer, npm and Git. Start from a committed checkout. The build pins the commit and its workshop tree. No second checkout or running daemon is needed to build.

```sh
npm ci --ignore-scripts
npm run typecheck
npm test
npm run build -- dist/package
dist/package/bin/wayfinder --json capabilities
```

Choose a new output directory for each build. Install the **built package directory** in Paseo. The root contains build inputs. The server and browser assets, CLI, workshop, sketch runtime and checker ship together. Keep the private library, profiles, release backups and credentials outside Git.

[Using wayfinder](wayfinder/operator/README.md) · [Development and verification](wayfinder/operator/IMPLEMENTATION.md) · [Updates and rollback](wayfinder/operator/TRANSITION.md) · [Departure](wayfinder/operator/DISTRIBUTION.md)
