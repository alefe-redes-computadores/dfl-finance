// Derive Finance variants from the versioned ONE vector; no network or external fonts.
'use strict'
const fs = require('node:fs')
const path = require('node:path')
const sharp = require('sharp')
const root = path.resolve(__dirname, '..')
const art = fs.readFileSync(path.join(root, 'assets/branding/finance-r06.svg'), 'utf8').replace(/^[\s\S]*?<svg[^>]*>/, '').replace(/<\/svg>\s*$/, '')
const hml = process.env.NEXT_PUBLIC_APP_ENV === 'hml'
// The HML launcher retains Finance's mark while visibly distinguishing the sandbox.
const hmlRibbon = '<rect x="35" y="94" width="50" height="17" rx="5" fill="#FBBF24"/><path d="M42 98h3v3h4v-3h3v10h-3v-4h-4v4h-3zM55 98h3l3 4 3-4h3v10h-3v-6l-3 4-3-4v6h-3zM70 98h3v7h5v3h-8z" fill="#0E151B"/>'
const variantArt = hml ? art + hmlRibbon : art
const dark = variantArt.replace(/#0E151B/g, '#F7F6F2').replace(/#0F766E/g, '#50C9A0')
const ivory = '#F7F6F2'
const dfl = [...art.matchAll(/<path d="([^"]+)"\/>/g)].slice(0, 2).map(m => m[1])
const plate = radius => `<rect width="120" height="120" rx="${radius}" fill="${ivory}"/>`
const scale = (n, body) => `<g transform="translate(60 60) scale(${n}) translate(-60 -60)">${body}</g>`
const glyph = color => `<g fill="${color}" fill-rule="evenodd">${dfl.map(d => `<path d="${d}"/>`).join('')}</g>`
const compact = plate(27) + `<g transform="translate(0 7)">${glyph('#0E151B')}</g><rect x="36" y="87" width="48" height="7" rx="3.5" fill="#0F766E"/>`
const badge = `<g transform="translate(0 10)">${glyph('#FFFFFF')}</g><rect x="39" y="88" width="42" height="6" rx="3" fill="#FFFFFF"/>`
const svg = (size, body) => Buffer.from(`<svg xmlns="http://www.w3.org/2000/svg" width="${size}" height="${size}" viewBox="0 0 120 120">${body}</svg>`)
const write = (file, data) => { const dest = path.join(root, file); fs.mkdirSync(path.dirname(dest), { recursive:true }); fs.writeFileSync(dest, data) }
const png = (size, body) => sharp(svg(size, body)).png().toBuffer()
const paths = dfl.map(d => `    <path android:fillColor="#FFFFFFFF" android:fillType="evenOdd" android:pathData="${d}" />`).join('\n')
const vector = (size, ratio) => `<vector xmlns:android="http://schemas.android.com/apk/res/android" android:width="${size}dp" android:height="${size}dp" android:viewportWidth="120" android:viewportHeight="120">
  <group android:scaleX="${ratio}" android:scaleY="${ratio}" android:pivotX="60" android:pivotY="60">
    <group android:translateY="10">
${paths}
    </group>
    <path android:fillColor="#FFFFFFFF" android:pathData="M39,88 H81 V94 H39 Z"/>
  </group>
</vector>\n`
async function main() {
  const variants = [
    ['public/icon-192x192.png',192,plate(27)+art],
    ['public/icon-512x512.png',512,plate(27)+art],
    ['public/apple-touch-icon.png',180,plate(0)+art],
    ['public/icon-maskable-192x192.png',192,plate(0)+scale(.86,art)],
    ['public/icon-maskable-512x512.png',512,plate(0)+scale(.86,art)],
    ['public/icon-maskable-1024x1024.png',1024,plate(0)+scale(.86,art)],
    ['public/favicon-16x16.png',16,compact], ['public/favicon-32x32.png',32,compact],
    ['public/notification-icon.png',192,plate(27)+art],
    ['public/notification-badge.png',96,badge],
    ['assets/icon.png',1024,plate(0)+variantArt],
    ['assets/icon-foreground.png',1024,scale(.66,variantArt)],
    ['assets/icon-background.png',1024,plate(0)],
    ['assets/splash.png',2732,`<rect width="120" height="120" fill="#0E151B"/>`+scale(.34,dark)],
    ['assets/android/ic_dfl_finance_large.png',192,plate(27)+variantArt],
  ]
  for (const [file, size, body] of variants) write(file, await png(size, body))
  write('public/icon.svg', svg(512,plate(27)+art))
  const icon = await png(32,compact)
  const header = Buffer.alloc(22); header.writeUInt16LE(1,2); header.writeUInt16LE(1,4)
  header[6]=32; header[7]=32; header.writeUInt16LE(1,10); header.writeUInt16LE(32,12); header.writeUInt32LE(icon.length,14); header.writeUInt32LE(22,18)
  write('public/favicon.ico', Buffer.concat([header,icon]))
  // Native small icon must remain a 24dp white alpha-only resource.
  write('assets/android/ic_stat_dfl_finance.xml', vector(24,1).replace('android:viewportWidth="120" android:viewportHeight="120"', 'android:viewportWidth="24" android:viewportHeight="24"').replace('<group android:scaleX="1" android:scaleY="1" android:pivotX="60" android:pivotY="60">','<group android:scaleX="0.2" android:scaleY="0.2">'))
  write('assets/android/ic_launcher_monochrome.xml', vector(108,.7))
}
main().catch(err=>{console.error(err);process.exit(1)})
