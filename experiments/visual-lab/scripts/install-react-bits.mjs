// Fetch the original free React Bits components for private local evaluation.
// No source is copied into the Omikora git history. Git blob digests pin exact content.
import { createHash } from 'node:crypto';
import { mkdir, writeFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';
const revision = '6d8aba2fb120c47160fa415418daff032386372a';
const files = [
  {
    "path": "LICENSE.md",
    "sha": "4069ce9d0ef1a712c93d6ce48ade5d5667e0f5ee",
    "dest": "LICENSE.md"
  },
  {
    "path": "src/ts-default/Backgrounds/DotGrid/DotGrid.css",
    "sha": "dab8ab2d1ba723d01f0e6a8de632b19575ca47e3",
    "dest": "DotGrid/DotGrid.css"
  },
  {
    "path": "src/ts-default/Backgrounds/DotGrid/DotGrid.tsx",
    "sha": "47c3c28ae805d84a83e663030f4187185196d0fb",
    "dest": "DotGrid/DotGrid.tsx"
  },
  {
    "path": "src/ts-default/Backgrounds/Iridescence/Iridescence.css",
    "sha": "00288b70f1c72e29dcb29db7563fec16da597ce2",
    "dest": "Iridescence/Iridescence.css"
  },
  {
    "path": "src/ts-default/Backgrounds/Iridescence/Iridescence.tsx",
    "sha": "336cdfa8dc996b8260824dfe78acf6735d53725a",
    "dest": "Iridescence/Iridescence.tsx"
  },
  {
    "path": "src/ts-default/Backgrounds/LightRays/LightRays.css",
    "sha": "e1df97b2db3a0beb412a2d7b9cae5697f8cac08c",
    "dest": "LightRays/LightRays.css"
  },
  {
    "path": "src/ts-default/Backgrounds/LightRays/LightRays.tsx",
    "sha": "fdedf232ab87d0cb91ea81afb4a49ce143ffd61b",
    "dest": "LightRays/LightRays.tsx"
  },
  {
    "path": "src/ts-default/Backgrounds/LiquidChrome/LiquidChrome.css",
    "sha": "37c8159c4af7e274d6a8bc0347244254f34495d7",
    "dest": "LiquidChrome/LiquidChrome.css"
  },
  {
    "path": "src/ts-default/Backgrounds/LiquidChrome/LiquidChrome.tsx",
    "sha": "0519f63ac428039ab1c31d7cb25a1bc1ea524998",
    "dest": "LiquidChrome/LiquidChrome.tsx"
  },
  {
    "path": "src/ts-default/Backgrounds/Silk/Silk.css",
    "sha": "9a7c0bb233ace4df8a07672834d4b9b750888b75",
    "dest": "Silk/Silk.css"
  },
  {
    "path": "src/ts-default/Backgrounds/Silk/Silk.tsx",
    "sha": "ad8d8afe594efd56ab36811cbcbafb681affdf61",
    "dest": "Silk/Silk.tsx"
  }
];
const root = fileURLToPath(new URL('../vendor/react-bits/', import.meta.url));
const payloads = await Promise.all(files.map(async file => {
  const response = await fetch(`https://raw.githubusercontent.com/DavidHDev/react-bits/${revision}/${file.path}`, {signal:AbortSignal.timeout(45000)});
  if(!response.ok) throw new Error(`${file.path}: HTTP ${response.status}`);
  const bytes=Buffer.from(await response.arrayBuffer());
  const digest=createHash('sha1').update(`blob ${bytes.length}\0`).update(bytes).digest('hex');
  if(digest!==file.sha)throw new Error(`Integrity check failed: ${file.path}`);
  return {...file,bytes};
}));
for(const file of payloads){
  const dest=join(root,file.dest);await mkdir(dirname(dest),{recursive:true});await writeFile(dest,file.bytes);
}
console.log(`Installed five original React Bits backgrounds and their license from ${revision}. Restart Visual Lab.`);
