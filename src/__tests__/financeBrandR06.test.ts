import fs from 'node:fs'
import path from 'node:path'

const bytes = (file: string) => fs.readFileSync(path.join(process.cwd(), file))
const text = (file: string) => bytes(file).toString('utf8')

it('ships consistent icon dimensions and distinct small/large native resources', () => {
  for (const [file, size] of [
    ['assets/icon.png', 1024], ['assets/icon-foreground.png', 1024],
    ['assets/icon-background.png', 1024], ['assets/splash.png', 2732],
    ['assets/android/ic_dfl_finance_large.png', 192], ['public/notification-badge.png', 96],
    ['public/icon-192x192.png',192], ['public/icon-maskable-1024x1024.png',1024],
  ] as const) {
    const data = bytes(file)
    expect(data.subarray(1,4).toString()).toBe('PNG')
    expect(data.readUInt32BE(16)).toBe(size)
    expect(data.readUInt32BE(20)).toBe(size)
  }
  const small = text('assets/android/ic_stat_dfl_finance.xml')
  expect(small).toContain('android:viewportWidth="24"')
  expect(small).toContain('android:fillColor="#FFFFFFFF"')
  expect(text('scripts/prepare-android-notification-icon.mjs')).toContain('@drawable/ic_launcher_monochrome')
  expect(text('scripts/prepare-android-notification-icon.mjs')).toContain('ic_dfl_finance_large.png')
  expect(text('capacitor.config.ts')).toContain("appId: 'com.dflfinance.app'")
})

it('isolates HML package and callback while keeping production package and signer', () => {
  const config = text('capacitor.config.ts')
  const workflow = text('.github/workflows/android-build.yml')
  expect(config).toContain("config.appId = 'com.dflfinance.app.hml'")
  expect(config).toContain("config.appName = 'DFL Finance HML'")
  expect(workflow).toContain('callback_scheme = "dfl-hml"')
  expect(workflow).toContain('DFL_FINANCE_DEBUG_KEYSTORE_BASE64')
  expect(workflow).toContain('expected_package = "com.dflfinance.app.hml"')
  expect(workflow).toContain("github.ref == 'refs/heads/main'")
})
