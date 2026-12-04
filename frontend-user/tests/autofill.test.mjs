import { readFileSync } from 'node:fs'
import { strict as assert } from 'node:assert'
import { test } from 'node:test'

/**
 * Autofill: every personal-data input carries the right autocomplete token
 * (and email/phone inputs use the matching type for mobile keyboards).
 * Passport numbers deliberately stay autocomplete="off".
 */
const read = (p) => readFileSync(new URL(`../${p}`, import.meta.url), 'utf8')

function inputLine(file, marker) {
  const src = read(file)
  const line = src.split('\n').find((l) => l.includes(marker) && l.includes('<input'))
  assert.ok(line, `${file} :: ${marker} exists`)
  return line
}

test('saved-traveler form is autofillable', () => {
  assert.ok(inputLine('pages/my/passengers.vue', 'f.nameKo').includes('autocomplete="name"'), 'nameKo')
  assert.ok(inputLine('pages/my/passengers.vue', 'f.lastNameEn').includes('autocomplete="family-name"'), 'lastNameEn')
  assert.ok(inputLine('pages/my/passengers.vue', 'f.firstNameEn').includes('autocomplete="given-name"'), 'firstNameEn')
  assert.ok(inputLine('pages/my/passengers.vue', 'f.birthDate').includes('autocomplete="bday"'), 'birthDate')
})

test('checkout traveler birth date is autofillable', () => {
  assert.ok(inputLine('pages/checkout/index.vue', 't.birthDate').includes('autocomplete="bday"'), 't.birthDate')
})

test('itinerary-change contact uses autofill tokens and input types', () => {
  assert.ok(inputLine('components/BookingDetail.vue', 'chgContact.name').includes('autocomplete="name"'), 'name token')
  const email = inputLine('components/BookingDetail.vue', 'chgContact.email')
  assert.ok(email.includes('type="email"'), 'email type')
  assert.ok(email.includes('autocomplete="email"'), 'email token')
  const phone = inputLine('components/BookingDetail.vue', 'chgContact.phone')
  assert.ok(phone.includes('type="tel"'), 'phone type')
  assert.ok(phone.includes('autocomplete="tel"'), 'phone token')
})

test('passport numbers stay out of autofill', () => {
  for (const [file, marker] of [['pages/my/passengers.vue', 'f.passportNumber'], ['pages/checkout/index.vue', 't.passportNumber']]) {
    assert.ok(inputLine(file, marker).includes('autocomplete="off"'), `${file} passport off`)
  }
})
