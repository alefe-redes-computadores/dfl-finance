import fs from 'node:fs'
import path from 'node:path'

const source = 'assets/android/ic_stat_dfl_finance.xml'
const targetDir = 'android/app/src/main/res/drawable'
const target = path.join(targetDir, 'ic_stat_dfl_finance.xml')

if (!fs.existsSync(source)) {
  throw new Error(`Small icon VectorDrawable ausente: ${source}`)
}

const xml = fs.readFileSync(source, 'utf8')
for (const [ok, message] of [
  [xml.includes('<vector'), 'não é VectorDrawable'],
  [xml.includes('android:fillColor="#FFFFFFFF"'), 'máscara não é branca/monocromática'],
  [xml.includes('android:viewportWidth="24"'), 'viewportWidth inesperado'],
  [xml.includes('android:viewportHeight="24"'), 'viewportHeight inesperado'],
]) {
  if (!ok) throw new Error(`Small icon inválido: ${message}`)
}

fs.mkdirSync(targetDir, { recursive: true })

// Remove legado PNG para impedir resolução ambígua do mesmo resource name.
for (const ext of ['png', 'webp', 'jpg', 'jpeg']) {
  const legacy = path.join(targetDir, `ic_stat_dfl_finance.${ext}`)
  if (fs.existsSync(legacy)) fs.rmSync(legacy)
}

fs.copyFileSync(source, target)

if (!fs.existsSync(target) || fs.statSync(target).size === 0) {
  throw new Error('Falha ao restaurar VectorDrawable no Android')
}

console.log(`Notification small icon restaurado: ${target}`)

// Keep large and adaptive monochrome resources in the same build as the small icon.
const large = 'assets/android/ic_dfl_finance_large.png'
const largeDir = 'android/app/src/main/res/drawable-nodpi'
fs.mkdirSync(largeDir, { recursive: true })
fs.copyFileSync(large, path.join(largeDir, 'ic_dfl_finance_large.png'))
fs.copyFileSync('assets/android/ic_launcher_monochrome.xml', path.join(targetDir, 'ic_launcher_monochrome.xml'))

const adaptiveDir = 'android/app/src/main/res/mipmap-anydpi-v26'
for (const name of ['ic_launcher.xml', 'ic_launcher_round.xml']) {
  const file = path.join(adaptiveDir, name)
  const value = fs.readFileSync(file, 'utf8')
  if (!value.includes('</adaptive-icon>')) throw new Error(`Adaptive icon inválido: ${file}`)
  // Capacitor inserts 16.7% insets; our foreground already owns the safe area.
  // Applying another inset would visually shrink the mark on Android.
  fs.writeFileSync(file, `<?xml version="1.0" encoding="utf-8"?>
<adaptive-icon xmlns:android="http://schemas.android.com/apk/res/android">
  <background android:drawable="@color/dfl_finance_launcher_background" />
  <foreground android:drawable="@mipmap/ic_launcher_foreground" />
  <monochrome android:drawable="@drawable/ic_launcher_monochrome" />
</adaptive-icon>
`)

}
fs.writeFileSync('android/app/src/main/res/values/dfl_finance_brand.xml', '<?xml version="1.0" encoding="utf-8"?><resources><color name="dfl_finance_launcher_background">#F7F6F2</color><color name="dfl_finance_splash_background">#0E151B</color><color name="dfl_finance_notification_color">#0F766E</color></resources>\n')
const stylesPath = 'android/app/src/main/res/values/styles.xml'
const styles = fs.readFileSync(stylesPath, 'utf8')
const launchTheme = '<style name="AppTheme.NoActionBarLaunch" parent="Theme.SplashScreen">'
if (!styles.includes(launchTheme)) throw new Error('Tema de splash Android não encontrado')
if (!styles.includes('windowSplashScreenAnimatedIcon')) {
  fs.writeFileSync(stylesPath, styles.replace(launchTheme, launchTheme + '\n        <item name="windowSplashScreenBackground">@color/dfl_finance_splash_background</item>\n        <item name="windowSplashScreenAnimatedIcon">@mipmap/ic_launcher</item>'))
}
console.log('Finance R06: large notification icon and adaptive monochrome restored.')
