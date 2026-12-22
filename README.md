# engel.dev

Oh hey, you found my website! Well, you found the source code anyway, if you haven't already checked out my website at
[engel.dev](https://engel.dev) you should. Actually, let me know if you found this on GitHub before you found my website.

## Pardon My Dust

I am in the process of rebuilding this website to serve me better. This will be making use of 11ty for it's simplicity
and once complete it will be hosted on Digital Ocean. The previous version of this website served me well but given that
I no longer make videos on YouTube and have started focusing more on photography, writing, and other hobbies, it is time
to rebuild this website.

## Project Organization

```
engel.dev/
├── apps/
│   └── web/        ← 11ty static site
├── packages/
├── tools/
│   └── writer/     ← local article editor, never deployed
└── package.json
```

## Writing Articles

```shell
pnpm install   # first time only
npm run write  # opens the editor at http://localhost:4321
```

With pnpm 11, the install ends with an `ERR_PNPM_IGNORED_BUILDS` message about `sharp` and adds an `allowBuilds` entry to
`pnpm-workspace.yaml`. The writer works anyway, so you can undo that edit. `pnpm write` stops on the same message, so use
`npm run write`.

The writer edits the markdown files in `apps/web/blog/posts` and previews them with the real site. It only runs on your
machine: it never commits, pushes, or deploys.

- New articles are drafts (`draft: true` in the frontmatter). Every site build skips them, including `eleventy --serve`.
- **Mark as ready** removes the flag. The article goes live the next time you commit and deploy.
- **Back to draft** takes an article down on the next deploy. When deploying from your machine, run `npm run clean` in
  `apps/web` before building, because old pages stay in `_site`.
- Drafts save as you type. Ready articles save when you press Save or ⌘S.
- Images go to `apps/web/assets/images/source`. The site copies that whole folder, so a committed image is public even
  while its article is a draft.
- Discarded drafts move to `tools/writer/.trash`.
