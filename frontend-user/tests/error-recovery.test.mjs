import { readFileSync } from 'node:fs'
import { strict as assert } from 'node:assert'
import { test } from 'node:test'

/**
 * Error-recovery UX: every failure panel must offer a retry (not just a way
 * out), and every inline retry/recovery action must meet the 28px touch
 * target (WCAG 2.5.8) via .tap-inline without moving the row.
 */
const read = (p) => readFileSync(new URL(`../${p}`, import.meta.url), 'utf8')

test('tap-inline pads inline actions to 28px+ with compensating margins', () => {
  const css = read('assets/css/tailwind.css')
  const m = css.match(/\.tap-inline \{([^}]*)\}/)
  assert.ok(m, '.tap-inline utility defined')
  for (const cls of ['inline-block', '-my-1.5', 'py-1.5', '-mx-2', 'px-2']) {
    assert.ok(m[1].includes(cls), `.tap-inline carries ${cls}`)
  }
})

test('every inline error-row retry meets the 28px touch target', () => {
  const sites = [
    ['pages/my/index.vue', '@click="load"'],
    ['pages/esim.vue', '@click="load"'],
    ['pages/insurance.vue', '@click="load"'],
    ['components/ProductRail.vue', '@click="load"'],
    ['components/ReviewsSection.vue', '@click="loadReviews"'],
    ['components/BookingMessages.vue', '@click="load"'],
    ['components/InquiryThread.vue', '@click="load"'],
    ['pages/index.vue', '@click="loadActivities"'],
  ]
  for (const [file, handler] of sites) {
    const src = read(file)
    const line = src.split('\n').find((l) => l.includes('common.retry') && l.includes(handler))
    assert.ok(line, `${file} has an inline retry`)
    assert.ok(line.includes('tap-inline'), `${file} retry meets the touch target`)
  }
})

test('flight out-lost recovery link meets the touch target', () => {
  const src = read('pages/flights/search.vue')
  const line = src.split('\n').find((l) => l.includes('repickFromOut'))
  assert.ok(line, 'repick link exists')
  assert.ok(line.includes('tap-inline'), 'repick link meets the touch target')
})

test('booking detail error panel offers retry, not just a way out', () => {
  const src = read('components/BookingDetail.vue')
  const panel = src.slice(src.indexOf('data-testid="booking-error"'), src.indexOf('data-testid="booking-detail"'))
  assert.ok(panel.includes('@click="retry"'), 'retry button wired')
  assert.ok(panel.includes('common.retry'), 'retry label')
  assert.ok(panel.includes('/my/bookings'), 'list link kept')
  const m = src.match(/function retry\(\) \{([^}]*)\}/)
  assert.ok(m, 'retry() defined')
  assert.ok(m[1].includes("error.value = ''"), 'retry clears the error')
  assert.ok(m[1].includes('loading.value = true'), 'retry shows loading')
  assert.ok(m[1].includes('load()'), 'retry reloads')
})
