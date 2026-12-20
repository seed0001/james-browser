# james-browser
James: an assisted web browser for Windows. Installers and updates.


## The source

- `browser/`: the Electron app, its pages, the password vault and the tools James works pages with
- `src/`: James's mind: the model, memory, Discord and voice
- `installer/`: builds and publishes the installer
- `scripts/`: the checks
- `tools/laya/`: the small model that judges what a line said mid-answer means

Not in this repo: settings and keys, memory and logs, the lines Laya was taught with, the models, and the engine and
hearing files that go into the installer. The installer can't be built without those last two.
