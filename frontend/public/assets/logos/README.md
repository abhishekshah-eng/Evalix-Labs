# Provider and lab logos

Copied unmodified from LiteLLM's dashboard (`ui/litellm-dashboard/public/assets/logos/`, github.com/BerriAI/litellm,
commit `8bcb35a`, 30 Dec 2026), the same files LiteLLM shows on its models page. The LiteLLM repository is MIT-licensed
(Copyright (c) 2023 Berri AI); `claude.svg` carries its own LobeHub MIT notice. Every logo is the trademark of its owner
and is used only to identify that provider or lab.

Each file was checked before it was added: SVGs contain no scripts, event handlers or external references, and image
files match their format's signature. `src/lib/catalogLogos.ts` maps catalogue provider and lab ids to these files.

## `lobehub/`

From LobeHub's icon set (`@lobehub/icons-static-svg` 1.107.0 on npm, github.com/lobehub/lobe-icons, MIT, Copyright (c)
LobeHub). The colour variant (`*-color.svg`) is used where one exists. Matched to catalogue ids by exact name only;
near-matches that name a different company (for example "Architect Inference" against Liquid AI) were left out.

## `sites/`

Each provider's own site icon, taken from the `<link rel="icon">` or `apple-touch-icon` on the provider's homepage. The
homepage is the domain of the provider's API or docs address in models.dev or LiteLLM. For a few with no address
there (Heroku, DuckDuckGo, You.com, Nscale, Serper, Linkup, Reducto, TinyFish) the brand's own domain was used, and only
when the page title names the provider. Only SVGs and PNGs of 48 px or larger were kept.

Later additions for the sample-config dropdown (1 Jan 2027), checked the same way:
- `lobehub/dolphin.svg`, `liquid.svg`, `ling-color.svg`: same LobeHub package and version as above.
- `sites/`: particle.ai, thinkingmachines.ai, paperinstruments.com, sarvam.ai, subq.ai, writer.com and elorian.ai
  (each page title names the lab).

## `hf/`

Open-weight labs' own organisation avatars on Hugging Face (`/api/organizations/<org>/avatar`), saved as served
(WebP): PrimeIntellect, ricursiveAI, swiss-ai (Apertus), affine-sn120, lightonai, mindlab-research, openbmb,
pipecat-ai and RadixArk. Personal avatars were not used.
