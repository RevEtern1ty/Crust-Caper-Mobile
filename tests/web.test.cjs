const assert = require('node:assert/strict');
const { mkdir, readFile } = require('node:fs/promises');
const { resolve } = require('node:path');
const { after, before, test } = require('node:test');
const { chromium } = require('playwright-core');
const { createPreviewServer } = require('../tooling/preview-server.cjs');

const root = resolve('dist');
const server = createPreviewServer(root);

let browser;
let base;
before(async () => {
  await readFile(resolve(root, 'index.html'));
  await new Promise(done => server.listen(0, '127.0.0.1', done));
  base = 'http://127.0.0.1:' + server.address().port;
  const executablePath = process.env.CRUST_CHROMIUM_EXECUTABLE;
  browser = await chromium.launch(executablePath ? { executablePath } : { channel: 'chrome' });
});
after(async () => {
  try {
    await browser?.close();
  } finally {
    if (server.listening) await new Promise(done => server.close(done));
  }
});

async function newContext(t, width = 390, height = 844) {
  const context = await browser.newContext({
    viewport: { width, height },
    isMobile: true,
    hasTouch: true,
  });
  t.after(() => context.close());
  return context;
}

async function newPage(context, clock = 'fixed') {
  const page = await context.newPage();
  const errors = [];
  page.on('pageerror', error => errors.push({ kind: 'page', message: error.message }));
  page.on('console', item => {
    if (item.type() === 'error') errors.push({ kind: 'console', message: item.text(), url: item.location().url });
  });
  page.setDefaultTimeout(7500);
  const demoTime = new Date('2026-06-15T10:02:00Z');
  if (clock === 'fixed') await page.clock.setFixedTime(demoTime);
  if (clock === 'installed') await page.clock.install({ time: demoTime });
  await page.goto(base);
  const browse = button(page, 'Browse menu');
  const product = button(page, /^Double Smash,/);
  await browse.or(product).first().waitFor();
  if (await browse.isVisible()) await browse.click();
  await product.waitFor();
  return { page, errors };
}

function button(page, name) {
  return page.getByRole('button', { name, exact: typeof name === 'string' });
}

test('tapping the selected Menu tab returns to the start of the menu', async t => {
  const { page } = await newPage(await newContext(t, 320, 568));
  const title = page.getByRole('heading', { name: 'Menu', exact: true }).first();
  const scrolled = await title.evaluate(element => {
    let container = element.parentElement;
    while (container && !(['auto', 'scroll'].includes(getComputedStyle(container).overflowY)
      && container.scrollHeight > container.clientHeight)) container = container.parentElement;
    if (!container) return 0;
    container.scrollTop = container.scrollHeight;
    return container.scrollTop;
  });
  assert.ok(scrolled > 100, 'The menu must actually be scrolled away from its heading');
  await page.getByRole('tab', { name: 'Menu', exact: true }).tap();
  await title.evaluate(element => new Promise((resolve, reject) => {
    const deadline = performance.now() + 1500;
    function check() {
      if (element.getBoundingClientRect().top >= 0) resolve();
      else if (performance.now() > deadline) reject(new Error('The active tab did not return to the start'));
      else requestAnimationFrame(check);
    }
    check();
  }));
});

async function shown(page, name) {
  await page.getByText(name, { exact: typeof name === 'string' }).filter({ visible: true }).first().waitFor();
}

async function fillCart(page) {
  await button(page, /^Double Smash,/).click();
  await button(page, /^Add to cart/).click();
  await button(page, /^View cart/).click();
}

async function reviewCheckout(page, { validatePhone = false, withKeyboard = false } = {}) {
  await button(page, 'Choose pickup time').click();
  const slot = page.getByRole('radiogroup', { name: 'Pickup time' }).getByRole('radio').first();
  if (validatePhone) await slot.press('Space');
  else await slot.click();
  assert.equal(await slot.getAttribute('aria-checked'), 'true');
  if (validatePhone) {
    const phone = page.getByLabel('Demo phone number');
    const message = 'Enter the demo phone number shown here.';
    assert.notEqual(await phone.getAttribute('aria-invalid'), 'true');
    await button(page, 'Review order').click();
    await shown(page, message);
    assert.equal(await phone.getAttribute('aria-invalid'), 'true');
    await phone.and(page.locator(':focus')).waitFor();
    assert.equal(await phone.evaluate(input => document.getElementById(input.getAttribute('aria-describedby'))?.textContent), message);
  }
  await button(page, 'Use demo number').click();
  if (validatePhone) {
    const phone = page.getByLabel('Demo phone number');
    assert.notEqual(await phone.getAttribute('aria-invalid'), 'true');
    assert.equal(await page.getByText('Enter the demo phone number shown here.', { exact: true }).count(), 0);
  }
  const review = button(page, 'Review order');
  if (withKeyboard) await review.press('Enter');
  else await review.click();
  await shown(page, 'Included tax');
}

async function confirmCheckout(page, validatePhone = false) {
  await reviewCheckout(page, { validatePhone });
  await button(page, /^Confirm 9,200 RWF/).click();
  await button(page, 'Leave payment pending').click();
  await shown(page, /This payment is being checked/);
}

test('welcome is bilingual, keyboard-accessible and shown only once', async t => {
  const page = await (await newContext(t, 320, 568)).newPage();
  const errors = [];
  page.on('pageerror', error => errors.push(error.message));
  await page.goto(base);
  await shown(page, /Big flavour/);
  assert.equal(await button(page, /^Double Smash,/).count(), 0);
  assert.equal(await page.getByRole('tab').count(), 0);
  await shown(page, 'Double Smash');
  assert.equal(await isInViewport(button(page, 'Browse menu')), true);
  await capture(page, '320-en-welcome');
  await button(page, 'Ikinyarwanda').click();
  await shown(page, /Uburyohe bwinshi/);
  assert.equal(await page.locator('html').getAttribute('lang'), 'rw');
  assert.equal(await button(page, 'Ikinyarwanda').getAttribute('aria-pressed'), 'true');
  const browse = button(page, 'Reba ifunguro');
  assert.equal(await isInViewport(browse), true);
  await capture(page, '320-rw-welcome');
  await browse.press('Enter');
  await button(page, /^Double Smash,/).waitFor();
  assert.equal(await page.getByRole('tab').count(), 3);
  await page.reload();
  await button(page, /^Double Smash,/).waitFor();
  assert.equal(await button(page, 'Reba ifunguro').count(), 0);
  assert.deepEqual(errors, []);
});

test('direct product, saved cart and order history bypass the welcome', async t => {
  const link = await (await newContext(t)).newPage();
  await link.goto(base + '/product/double-smash');
  await button(link, /^Add to cart/).waitFor();
  assert.equal(await button(link, 'Browse menu').count(), 0);

  const { page } = await newPage(await newContext(t));
  await fillCart(page);
  const clearWelcome = () => page.evaluate(() => localStorage.removeItem('crustcaper.welcome.v1'));
  await clearWelcome();
  await page.goto(base);
  await button(page, /^View cart/).waitFor();
  assert.equal(await button(page, 'Browse menu').count(), 0);
  await page.waitForFunction(() => localStorage.getItem('crustcaper.welcome.v1') === '1');

  await button(page, /^View cart/).click();
  await button(page, 'Remove one Double Smash').click();
  await shown(page, 'Your cart is empty');
  await page.goto(base);
  await button(page, /^Double Smash,/).waitFor();
  assert.equal(await button(page, 'Browse menu').count(), 0);

  await fillCart(page);
  await confirmCheckout(page);
  const orderId = await lastOrderId(page);
  await clearWelcome();
  await page.goto(base);
  await button(page, /^Double Smash,/).waitFor();
  assert.equal(await button(page, 'Browse menu').count(), 0);
  assert.equal(await lastOrderId(page), orderId);

  await page.evaluate(() => {
    const checkoutKey = 'crustcaper.checkout.v1';
    const journal = JSON.parse(sessionStorage.getItem(checkoutKey));
    sessionStorage.setItem(checkoutKey, JSON.stringify({ ...journal, active: null }));
  });
  await clearWelcome();
  await page.goto(base);
  await button(page, /^Double Smash,/).waitFor();
  assert.equal(await button(page, 'Browse menu').count(), 0);
  assert.equal(await lastOrderId(page), orderId);
  assert.equal(await button(page, /^View cart/).count(), 0);
});

const draftStorageKey = 'crustcaper.draft.v1';

function savedCartQuantity(page) {
  return page.evaluate(key => JSON.parse(sessionStorage[key]).cart[0].quantity, draftStorageKey);
}

test('recovering cart storage keeps the already opened menu visible', async t => {
  const page = await (await newContext(t, 320, 568)).newPage();
  await page.addInitScript(key => {
    const getItem = Storage.prototype.getItem;
    Storage.prototype.getItem = function (name) {
      if (this === sessionStorage && name === key && !window.allowDraftRead) {
        throw new DOMException('Injected cart read failure', 'SecurityError');
      }
      return getItem.call(this, name);
    };
  }, draftStorageKey);
  await page.goto(base);
  await shown(page, 'Your saved cart could not be opened.');
  await page.evaluate(() => { window.allowDraftRead = true; });
  await button(page, 'Retry cart storage').click();
  await page.getByRole('alert').filter({ hasText: 'Your saved cart could not be opened.' }).waitFor({ state: 'hidden' });
  await button(page, /^Double Smash,/).waitFor();
  assert.equal(await button(page, 'Browse menu').count(), 0);
});

test('cart keyboard controls identify each configuration in both languages', async t => {
  const { page, errors } = await newPage(await newContext(t, 320));
  await fillCart(page);
  await page.goto(base);
  await button(page, /^Double Smash,/).click();
  await button(page, /Extra cheese/).press('Space');
  await button(page, /^Add to cart/).press('Enter');
  await button(page, /^View cart/).press('Enter');
  await shown(page, 'Your cart');
  await shown(page, 'Extra cheese');

  const quantities = () => page.evaluate(key => JSON.parse(sessionStorage[key]).cart
    .map(line => [line.modifierIds.join(','), line.quantity]), draftStorageKey);
  assert.equal(await button(page, 'Edit options for Double Smash').count(), 1);
  await button(page, /^Add one Double Smash.*Extra cheese/).press('Enter');
  assert.deepEqual(await quantities(), [['', 1], ['extra-cheese', 2]]);
  assert.equal(await button(page, /^Remove one Double Smash.*Extra cheese/).count(), 1);
  assert.equal(await button(page, /^Edit options.*Double Smash.*Extra cheese/).count(), 1);

  await page.goto(base + '/settings');
  await button(page, 'Kinyarwanda').press('Space');
  await shown(page, 'Amagenamiterere');
  await page.goto(base + '/cart');
  await shown(page, 'Igitebo cyawe');
  const cheese = 'Foromaje y’inyongera';
  const rwAdd = button(page, new RegExp('^Ongeramo imwe muri Double Smash.*' + cheese));
  const rwRemove = button(page, new RegExp('^Kuramo imwe muri Double Smash.*' + cheese));
  const rwEdit = button(page, new RegExp('^Hindura ibyo wahisemo.*Double Smash.*' + cheese));
  await rwRemove.press('Enter');
  assert.deepEqual(await quantities(), [['', 1], ['extra-cheese', 1]]);
  assert.equal(await rwAdd.count(), 1);
  assert.equal(await rwEdit.count(), 1);
  assert.deepEqual(errors, []);
});

test('rapid quantity changes accumulate while respecting the cart limit', async t => {
  const { page, errors } = await newPage(await newContext(t));
  await fillCart(page);
  const add = button(page, 'Add one Double Smash');
  const remove = button(page, 'Remove one Double Smash');
  await add.evaluate(element => { element.click(); element.click(); });
  await shown(page, '27,600 RWF');
  assert.equal(await savedCartQuantity(page), 3);
  await add.evaluate(element => { for (let press = 0; press < 12; press++) element.click(); });
  await shown(page, '82,800 RWF');
  assert.equal(await add.isDisabled(), true);
  await remove.evaluate(element => { element.click(); element.click(); });
  await shown(page, '64,400 RWF');
  assert.equal(await savedCartQuantity(page), 7);
  assert.deepEqual(errors, []);
});

test('a customer can choose quantity before adding and recover when options would exceed the cart limit', async t => {
  const { page, errors } = await newPage(await newContext(t, 320, 568));
  const product = button(page, /^Double Smash,/);
  const addOne = button(page, 'Add one Double Smash');
  const removeOne = button(page, 'Remove one Double Smash');
  const extraCheese = button(page, /Extra cheese/);

  await product.tap();
  await addOne.waitFor();
  assert.equal(await removeOne.isDisabled(), true);
  await extraCheese.press('Space');
  await addOne.evaluate(element => { for (let press = 0; press < 7; press++) element.click(); });
  await button(page, 'Add to cart · 77,600 RWF').tap();
  await button(page, 'View cart · 77,600 RWF').waitFor();

  await product.tap();
  await addOne.press('Enter');
  await button(page, 'Add to cart · 18,400 RWF').waitFor();
  await extraCheese.press('Space');
  await shown(page, 'You can add up to 1 more with these options.');
  assert.equal(await button(page, 'Add to cart · 19,400 RWF').isDisabled(), true);
  assert.equal(await addOne.isDisabled(), true);
  await removeOne.press('Enter');
  await button(page, 'Add to cart · 9,700 RWF').tap();

  await button(page, 'View cart · 87,300 RWF').tap();
  await shown(page, 'Your cart');
  await shown(page, '87,300 RWF');
  const lines = await page.evaluate(key => JSON.parse(sessionStorage[key]).cart, draftStorageKey);
  assert.deepEqual(lines, [{ sku: 'double-smash', modifierIds: ['extra-cheese'], quantity: 9, unitPrice: 9700 }]);
  assert.deepEqual(errors, []);
});

test('the customer can edit a full cart and recover an oversized saved cart', async t => {
  const { page } = await newPage(await newContext(t));
  const cart = Array.from({ length: 49 }, (_, index) => ({
    sku: `previous-menu-${index}`, modifierIds: [], unitPrice: 1000, quantity: 1,
  }));
  cart.push({ sku: 'double-smash', modifierIds: [], unitPrice: 9200, quantity: 1 });
  async function restore(lines, route) {
    await page.evaluate(({ key, lines }) => {
      sessionStorage.setItem(key, JSON.stringify({ cart: lines, locale: 'en' }));
    }, { key: draftStorageKey, lines });
    await page.goto(base + route);
  }

  await restore(cart, '/product/fries');
  await shown(page, /An order can include up to 50/);
  assert.equal(await button(page, /^Add to cart/).isDisabled(), true);

  await page.goto(base + '/product/double-smash');
  await button(page, /^Add to cart/).click();
  await page.waitForFunction(key => {
    const lines = JSON.parse(sessionStorage.getItem(key)).cart;
    return lines.length === 50 && lines.find(line => line.sku === 'double-smash')?.quantity === 2;
  }, draftStorageKey);

  await restore([...cart, { sku: 'fries', modifierIds: [], unitPrice: 2400, quantity: 1 }], '/checkout');
  await shown(page, /An order can include up to 50/);
  assert.equal(await page.getByText('Your cart cannot be filled as selected. Edit it to continue.').count(), 0);
  await button(page, 'Edit cart').click();
  await shown(page, /An order can include up to 50/);
  assert.equal(await button(page, 'Choose pickup time').isDisabled(), true);
  await button(page, 'Remove one previous-menu-0').click();
  await page.getByText(/An order can include up to 50/).waitFor({ state: 'detached' });
});

test('a failed cart read keeps saved data and can recover without reloading', async t => {
  const { page, errors } = await newPage(await newContext(t, 320, 568));
  await fillCart(page);
  assert.equal(await savedCartQuantity(page), 1);
  await page.addInitScript(key => {
    const getItem = Storage.prototype.getItem;
    Storage.prototype.getItem = function (name) {
      if (this === sessionStorage && name === key && !window.allowDraftRead) {
        throw new DOMException('Injected cart read failure', 'SecurityError');
      }
      return getItem.call(this, name);
    };
  }, draftStorageKey);
  await page.reload();
  await shown(page, 'Your saved cart could not be opened.');
  assert.equal(await page.getByText('Your cart is empty', { exact: true }).count(), 0);
  assert.equal(await page.getByText('Opening cart…', { exact: true }).count(), 0);
  assert.equal(await savedCartQuantity(page), 1);
  await capture(page, '320-en-cart-read-failure');

  await page.evaluate(() => localStorage.setItem('crustcaper.locale.v1', 'rw'));
  await page.reload();
  await shown(page, 'Agatebo kawe kabitswe ntikashoboye gufunguka.');
  assert.equal(await savedCartQuantity(page), 1);
  await capture(page, '320-rw-cart-read-failure');

  await page.evaluate(() => { window.allowDraftRead = true; });
  await button(page, 'Ongera ugerageze kubika agatebo').click();
  await button(page, 'Ongeramo imwe muri Double Smash').waitFor();
  await page.getByRole('alert').filter({ hasText: 'Agatebo kawe kabitswe ntikashoboye gufunguka.' }).waitFor({ state: 'hidden' });
  assert.equal(await savedCartQuantity(page), 1);
  assert.deepEqual(errors, []);
});

test('an unsaved cart write is shown and retry persists the latest cart', async t => {
  const { page, errors } = await newPage(await newContext(t));
  await fillCart(page);
  await page.evaluate(key => {
    const setItem = Storage.prototype.setItem;
    Storage.prototype.setItem = function (name, value) {
      if (this === sessionStorage && name === key && !window.allowDraftWrite) {
        throw new DOMException('Injected cart write failure', 'QuotaExceededError');
      }
      return setItem.call(this, name, value);
    };
  }, draftStorageKey);
  await button(page, 'Add one Double Smash').click();
  await shown(page, 'Your cart changes are unsaved. Keep this screen open and retry.');
  assert.equal(await button(page, 'Choose pickup time').isDisabled(), true);
  await button(page, 'Add one Double Smash').click();
  await shown(page, '27,600 RWF');
  assert.equal(await savedCartQuantity(page), 1);
  await capture(page, '390-en-cart-write-failure');

  await page.evaluate(() => { window.allowDraftWrite = true; });
  await button(page, 'Retry cart storage').click();
  await page.getByRole('alert').filter({ hasText: 'Your cart changes are unsaved.' }).waitFor({ state: 'hidden' });
  assert.equal(await button(page, 'Choose pickup time').isEnabled(), true);
  assert.equal(await savedCartQuantity(page), 3);
  await page.reload();
  await shown(page, '27,600 RWF');
  assert.deepEqual(errors, []);
});

function lastOrderId(page) {
  return page.evaluate(() => JSON.parse(sessionStorage.getItem('crustcaper.checkout.v1'))?.orderIds[0]);
}

test('guest pickup survives reload, failed payment, retry and reorder', async t => {
  const { page, errors } = await newPage(await newContext(t));
  await capture(page, '390-en-menu');
  await fillCart(page);
  await capture(page, '390-en-cart');
  await button(page, 'Add one Double Smash').click();
  await shown(page, '18,400 RWF');
  await button(page, 'Remove one Double Smash').click();
  await confirmCheckout(page, true);
  const orderId = await lastOrderId(page);
  await page.reload();
  await button(page, 'Open existing demo payment').click();
  await capture(page, '390-en-payment');
  await button(page, 'Simulate payment decline').click();
  await button(page, 'Retry demo payment').click();
  await button(page, 'Simulate successful payment').click();
  await shown(page, 'Order accepted');
  assert.equal(await page.getByText('Pickup code', { exact: true }).count(), 0);
  await button(page, 'Simulate preparation').click();
  await button(page, 'Simulate ready for pickup').click();
  await shown(page, 'Pickup code');
  await capture(page, '390-en-order-ready');
  await page.reload();
  await shown(page, 'Pickup code');
  assert.equal(await lastOrderId(page), orderId);
  await button(page, 'Simulate pickup').click();
  await shown(page, 'Picked up');
  assert.equal(await page.getByText('Pickup code', { exact: true }).count(), 0);
  await button(page, 'Review reorder').click();
  await button(page, 'Add these items to cart').click();
  await shown(page, '9,200 RWF');
  assert.deepEqual(errors, []);
});

test('Pickup keeps each ready code with its own order and hides it when verification fails', async t => {
  const { page, errors } = await newPage(await newContext(t, 320, 568));
  const tab = name => page.getByRole('tab', { name, exact: true });
  const pickupCode = page.getByTestId('pickup-order-code').and(page.locator(':not([aria-hidden="true"] *)'));

  async function placeReadyOrder() {
    await tab('Menu').tap();
    await fillCart(page);
    await reviewCheckout(page);
    await button(page, /^Confirm 9,200 RWF/).tap();
    await button(page, 'Simulate successful payment').tap();
    await button(page, 'Simulate preparation').tap();
    await button(page, 'Simulate ready for pickup').tap();
    await pickupCode.waitFor();
    const number = '#' + (await lastOrderId(page)).slice(-8).toUpperCase();
    return { number, code: await pickupCode.innerText() };
  }

  async function currentCodeMatches(expected) {
    await pickupCode.waitFor();
    assert.ok(await pickupCode.innerText() === expected, 'The displayed code must belong to the selected order.');
  }

  const first = await placeReadyOrder();
  const second = await placeReadyOrder();
  assert.notEqual(first.number, second.number);
  const orderHistory = await page.getByRole('heading', { name: 'Recent demo orders', exact: true }).boundingBox();
  const orderDetails = await page.getByRole('heading', { name: 'Order details', exact: true }).boundingBox();
  assert.ok(orderHistory.y < orderDetails.y);

  await tab('Pickup').tap();
  await shown(page, `Order ${second.number}`);
  await currentCodeMatches(second.code);
  assert.equal(await page.getByRole('heading', { name: 'At the counter', exact: true }).count(), 0,
    'A verified ready order should show its code without the empty-state directions');
  await tab('Orders').tap();
  await button(page, first.number).tap();
  await currentCodeMatches(first.code);
  await button(page, 'Pickup & help').tap();
  await shown(page, `Order ${first.number}`);
  await currentCodeMatches(first.code);
  await button(page, second.number).tap();
  await currentCodeMatches(second.code);
  await button(page, first.number).tap();
  await shown(page, `Order ${first.number}`);
  await currentCodeMatches(first.code);
  assert.equal(await button(page, first.number).getAttribute('aria-pressed'), 'true');
  await button(page, 'Open orders').tap();
  await currentCodeMatches(first.code);

  await page.evaluate(() => {
    const ledgerKey = 'crustcaper.demo.v1';
    sessionStorage.setItem('test.pickup.ledger', sessionStorage.getItem(ledgerKey));
    sessionStorage.setItem(ledgerKey, '{');
  });
  await button(page, 'Refresh order status').tap();
  await shown(page, 'Could not verify the pickup code.');
  assert.equal(await pickupCode.count(), 0);
  await tab('Pickup').tap();
  await shown(page, 'Could not check the order. Try again when you’re connected.');
  assert.equal(await pickupCode.count(), 0);

  await page.evaluate(() => {
    sessionStorage.setItem('crustcaper.demo.v1', sessionStorage.getItem('test.pickup.ledger'));
    sessionStorage.removeItem('test.pickup.ledger');
  });
  await button(page, 'Refresh order status').tap();
  await currentCodeMatches(first.code);
  await button(page, 'Open orders').tap();
  await button(page, 'Simulate pickup').tap();
  await shown(page, 'Picked up');
  await tab('Pickup').tap();
  await shown(page, 'Picked up');
  assert.equal(await pickupCode.count(), 0);
  await button(page, second.number).tap();
  await currentCodeMatches(second.code);
  assert.deepEqual(errors, []);
});

test('concurrent browser tabs can recover their own orders independently', async t => {
  const context = await newContext(t);
  const first = await newPage(context);
  const second = await newPage(context, 'system');
  for (const { page } of [first, second]) {
    await page.bringToFront();
    await fillCart(page);
  }
  await button(second.page, 'Add one Double Smash').click();
  await shown(second.page, '18,400 RWF');
  await first.page.bringToFront();
  await first.page.reload();
  await shown(first.page, '9,200 RWF');
  assert.equal(await first.page.getByText('18,400 RWF', { exact: true }).filter({ visible: true }).count(), 0);
  await reviewCheckout(first.page);
  await second.page.bringToFront();
  await second.page.reload();
  await shown(second.page, '18,400 RWF');
  await reviewCheckout(second.page);
  await capture(second.page, '390-en-two-item-review');
  // Start both writes before switching foreground tabs to observe their results.
  await Promise.all([
    button(first.page, /^Confirm 9,200 RWF/).dispatchEvent('click'),
    button(second.page, /^Confirm 18,400 RWF/).dispatchEvent('click'),
  ]);
  for (const { page } of [first, second]) {
    await page.bringToFront();
    await button(page, 'Leave payment pending').click();
    await shown(page, /This payment is being checked/);
  }
  assert.notEqual(await lastOrderId(first.page), await lastOrderId(second.page));

  for (const { page, errors } of [first, second]) {
    await page.bringToFront();
    await page.reload();
    await button(page, 'Open existing demo payment').click();
    await button(page, 'Simulate successful payment').click();
    await shown(page, 'Paid');
    assert.deepEqual(errors, []);
  }
});

test('a legacy browser order survives migration and missing demo data permits a new order', async t => {
  const { page, errors } = await newPage(await newContext(t));
  await fillCart(page);
  await confirmCheckout(page);
  const oldOrder = await lastOrderId(page);
  await page.evaluate(() => {
    const key = 'crustcaper.demo.v1';
    localStorage.setItem(key, sessionStorage.getItem(key));
    sessionStorage.removeItem(key);
  });
  await page.reload();
  await shown(page, /This payment is being checked/);
  assert.equal(await lastOrderId(page), oldOrder);

  await page.evaluate(() => {
    sessionStorage.removeItem('crustcaper.demo.v1');
    localStorage.removeItem('crustcaper.demo.v1');
  });
  await page.goto(base);
  await fillCart(page);
  await confirmCheckout(page);
  assert.notEqual(await lastOrderId(page), oldOrder);
  assert.deepEqual(errors, []);
});

test('keyboard selection exposes its state and changing language updates the document', async t => {
  const { page, errors } = await newPage(await newContext(t, 320));
  await button(page, /^Double Smash,/).click();
  const cheese = button(page, /Extra cheese/);
  await cheese.press('Space');
  assert.equal(await cheese.getAttribute('aria-pressed'), 'true');
  await shown(page, 'Add to cart · 9,700 RWF');
  await page.goto(base + '/settings');
  const kinyarwanda = button(page, 'Kinyarwanda');
  await kinyarwanda.press('Space');
  await shown(page, 'Amagenamiterere');
  assert.equal(await page.getByText('Amagenamiterere', { exact: true }).filter({ visible: true }).count(), 1);
  await capture(page, '320-rw-settings');
  assert.equal(await kinyarwanda.getAttribute('aria-pressed'), 'true');
  assert.equal(await page.locator('html').getAttribute('lang'), 'rw');
  await page.goto(base);
  await shown(page, 'Ifunguro');
  for (const name of ['Burgeri', 'Amafunguro', 'Ibyunganira', 'Ibinyobwa']) {
    const bounds = await button(page, name).boundingBox();
    assert.ok(bounds && bounds.x >= 0 && bounds.x + bounds.width <= 320 && bounds.height >= 48,
      `${name} must fit the narrow screen with a touch-sized target`);
  }
  await capture(page, '320-rw-menu');
  await button(page, 'Ibinyobwa').tap();
  await shown(page, 'Ikinyobwa kidasembuye');
  assert.equal(await page.evaluate(() => document.documentElement.scrollWidth), 320);
  await page.setViewportSize({ width: 430, height: 900 });
  assert.equal(await page.evaluate(() => document.documentElement.scrollWidth), 430);
  assert.deepEqual(errors, []);
});


async function capture(page, name, group = '.') {
  const root = process.env.CRUST_SCREENSHOT_DIR;
  if (!root) return;
  const directory = resolve(root, group);
  await mkdir(directory, { recursive: true });
  await page.screenshot({ path: resolve(directory, `${name}.png`), animations: 'disabled' });
}

async function isInViewport(locator) {
  return locator.evaluate(element => {
    const { left, right, top, bottom } = element.getBoundingClientRect();
    if (left < 0 || top < 0 || right > window.innerWidth || bottom > window.innerHeight) return false;
    return element.contains(document.elementFromPoint((left + right) / 2, (top + bottom) / 2));
  });
}

async function doubleVisibleText(page) {
  await page.evaluate(() => {
    const textElements = [...document.querySelectorAll('div, span, p, h1, h2, h3')].flatMap(element => {
      if (element.children.length || !element.textContent.trim() || element.closest('[aria-hidden=true], [hidden]')) return [];
      const { fontSize, lineHeight } = getComputedStyle(element);
      return [{ element, fontSize: parseFloat(fontSize), lineHeight: parseFloat(lineHeight) }];
    });
    for (const { element, fontSize, lineHeight } of textElements) {
      element.style.fontSize = `${fontSize * 2}px`;
      if (Number.isFinite(lineHeight)) element.style.lineHeight = `${lineHeight * 2}px`;
    }
  });
}

test('opening settings directly still provides a path back to the menu', async t => {
  const context = await newContext(t, 320);
  const page = await context.newPage();
  await page.goto(base + '/settings');
  await shown(page, 'Settings');
  await page.getByRole('link', { name: 'Menu, back', exact: true }).click();
  await button(page, 'Browse menu').click();
  await shown(page, 'Double Smash');
});

test('Kinyarwanda back links retain their destination and stack state', async t => {
  const { page } = await newPage(await newContext(t, 320));
  await page.goto(base + '/settings');
  await button(page, 'Kinyarwanda').click();
  const back = page.getByRole('link', { name: 'Subira · Ifunguro', exact: true });
  assert.equal(await back.getAttribute('href'), '/');
  await back.press('Enter');
  await button(page, /^Double Smash,/).click();
  const option = button(page, /Foromaje y’inyongera/);
  await option.click();
  await page.getByRole('button', { name: /Igitebo|Agatebo/i }).first().click();
  const product = page.getByRole('link', { name: 'Subira · Double Smash', exact: true });
  assert.equal(await product.getAttribute('href'), '/product/double-smash');
  await product.press('Enter');
  await option.waitFor();
  assert.equal(await option.getAttribute('aria-pressed'), 'true');
  await page.goto(base + '/privacy');
  assert.equal(await back.getAttribute('href'), '/');
  await back.click();
  await shown(page, 'Double Smash');
});

test('checkout displays review above the fold before enabling confirmation on a short screen', async t => {
  const { page, errors } = await newPage(await newContext(t, 320, 640));
  await fillCart(page);
  await reviewCheckout(page, { withKeyboard: true });
  const heading = page.getByText('Review your order', { exact: true });
  const visible = await heading.evaluate(element => {
    const rect = element.getBoundingClientRect();
    return rect.top >= 0 && rect.bottom < window.innerHeight;
  });
  assert.equal(visible, true, 'The review heading must be visible without scrolling past the form');
  assert.equal(await heading.evaluate(element => element === document.activeElement), true);
  assert.equal(await page.getByLabel('Demo phone number').filter({ visible: true }).count(), 0);
  await capture(page, '320-en-order-review');
  await button(page, 'Edit pickup or contact').press('Enter');
  await page.getByLabel('Demo phone number').waitFor({ state: 'visible' });
  assert.equal(await page.getByText('Pickup order', { exact: true }).evaluate(element => element === document.activeElement), true);
  assert.match(await page.getByLabel('Demo phone number').inputValue(), /250 700/);
  assert.deepEqual(errors, []);
});

test('checkout preserves valid pickup and contact while editing the cart', async t => {
  const { page, errors } = await newPage(await newContext(t, 320, 568));
  await fillCart(page);
  await reviewCheckout(page);
  await shown(page, '+250 700 000 000');
  assert.equal(await isInViewport(button(page, 'Edit pickup or contact')), true);
  await button(page, 'Edit cart').tap();
  await button(page, 'Add one Double Smash').tap();
  await button(page, 'Choose pickup time').tap();

  const phone = page.getByLabel('Demo phone number');
  const pickupTimes = page.getByRole('radiogroup', { name: 'Pickup time' });
  assert.equal(await phone.inputValue(), '+250 700 000 000');
  assert.equal(await pickupTimes.getByRole('radio').first().getAttribute('aria-checked'), 'true');
  await button(page, 'Review order').tap();
  await button(page, /^Confirm 18,400 RWF/).waitFor();

  await button(page, 'Edit cart').tap();
  await button(page, 'Remove one Double Smash').tap();
  await button(page, 'Remove one Double Smash').tap();
  await button(page, 'Browse the menu').tap();
  await fillCart(page);
  await button(page, 'Choose pickup time').tap();
  assert.equal(await phone.inputValue(), '');
  assert.equal(await pickupTimes.getByRole('radio', { checked: true }).count(), 0);
  assert.deepEqual(errors, []);
});

test('the cart shows its estimated total next to checkout even when the items scroll', async t => {
  const { page, errors } = await newPage(await newContext(t, 320, 568));
  for (const product of [/^Double Smash,/, /^Classic Smash,/, /^Caper Heat,/]) {
    await button(page, product).tap();
    await button(page, /^Add to cart/).tap();
  }
  await button(page, /^View cart/).tap();
  const amount = page.getByText('26,000 RWF', { exact: true }).filter({ visible: true });
  await amount.waitFor();
  assert.equal(await isInViewport(amount), true);
  assert.equal(await isInViewport(button(page, 'Choose pickup time')), true);
  await button(page, 'Remove one Double Smash').tap();
  await page.getByText('16,800 RWF', { exact: true }).filter({ visible: true }).waitFor();
  assert.deepEqual(errors, []);
});

test('pickup time can be selected with arrow keys without adding tab stops', async t => {
  const { page, errors } = await newPage(await newContext(t));
  await fillCart(page);
  await button(page, 'Choose pickup time').click();
  const radios = page.getByRole('radiogroup', { name: 'Pickup time' }).getByRole('radio');
  const first = radios.first();
  await first.press('ArrowDown');
  const second = radios.nth(1);
  assert.equal(await second.getAttribute('aria-checked'), 'true');
  assert.equal(await second.evaluate(element => element === document.activeElement), true);
  assert.equal(await first.getAttribute('tabindex'), '-1');
  assert.deepEqual(errors, []);
});

test('the first digit after a phone validation error reaches the field on a short screen', async t => {
  const { page } = await newPage(await newContext(t, 320, 568));
  await fillCart(page);
  await button(page, 'Choose pickup time').click();
  await page.getByRole('radio').first().press('Space');
  await button(page, 'Review order').press('Enter');
  await shown(page, 'Enter the demo phone number shown here.');
  // The browser scrolls to the invalid field after React has assigned focus.
  await page.evaluate(() => new Promise(resolve => {
    let timer;
    function scrolled() {
      clearTimeout(timer);
      timer = setTimeout(() => {
        document.removeEventListener('scroll', scrolled, true);
        resolve();
      }, 150);
    }
    document.addEventListener('scroll', scrolled, true);
    scrolled();
  }));
  await page.keyboard.type('3');
  assert.equal(await page.getByLabel('Demo phone number').inputValue(), '3');
});

test('checkout amounts fit the narrow Kinyarwanda screen at 200% text size', async t => {
  const { page, errors } = await newPage(await newContext(t, 320, 568));
  await button(page, /^Double Smash,/).click();
  await button(page, /Extra cheese/).click();
  await button(page, 'Add to cart · 9,700 RWF').click();
  await page.goto(base + '/settings');
  await button(page, 'Kinyarwanda').click();
  await shown(page, 'Amagenamiterere');
  await page.goto(base + '/checkout');
  await shown(page, 'Igiteranyo cy’agateganyo');
  const amounts = page.getByText('9,700 RWF', { exact: true }).filter({ visible: true });
  assert.equal(await amounts.count(), 2);
  const normalSizes = await amounts.evaluateAll(elements => elements.map(element => parseFloat(getComputedStyle(element).fontSize)));
  await doubleVisibleText(page);
  const allFit = await amounts.evaluateAll((elements, before) => elements.every((element, index) => {
    const text = document.createRange();
    text.selectNodeContents(element);
    const { left, right } = text.getBoundingClientRect();
    return Math.abs(parseFloat(getComputedStyle(element).fontSize) - before[index] * 2) < 0.1
      && left >= 0 && right <= document.documentElement.clientWidth;
  }), normalSizes);
  assert.equal(allFit, true);
  assert.deepEqual(errors, []);
});

// Range geometry catches clipped glyphs and mid-word wraps even when the accessible name is intact.
function measureSingleWord(element) {
  const range = document.createRange();
  range.selectNodeContents(element);
  const text = range.getBoundingClientRect();
  let left = 0, right = innerWidth, top = 0, bottom = innerHeight;
  for (let parent = element; parent; parent = parent.parentElement) {
    const rect = parent.getBoundingClientRect();
    const style = getComputedStyle(parent);
    if (style.overflowX !== 'visible' || parent.getAttribute('role') === 'tab') {
      left = Math.max(left, rect.left);
      right = Math.min(right, rect.right);
    }
    if (style.overflowY !== 'visible' || parent.getAttribute('role') === 'tab') {
      top = Math.max(top, rect.top);
      bottom = Math.min(bottom, rect.bottom);
    }
  }
  const fragments = [...range.getClientRects()].filter(rect => rect.width && rect.height);
  return {
    fontSize: parseFloat(getComputedStyle(element).fontSize),
    bounds: text.toJSON(),
    complete: fragments.length > 0 && fragments.every(rect => Math.abs(rect.bottom - text.bottom) <= 1)
      && text.left >= left - 1 && text.right <= right + 1 && text.top >= top - 1 && text.bottom <= bottom + 1,
  };
}

async function checkTabLayout(page, names, tabs, words, language, scale, normalSizes) {
  assert.equal(await page.getByRole('tab').count(), names.length);
  const measured = await Promise.all(words.map(word => word.evaluate(measureSingleWord)));
  for (const [index, word] of measured.entries()) {
    assert.ok(word.complete, `${['CrustCaper', 'screen heading', ...names][index]} must be fully readable on one line`);
    assert.ok(Math.abs(word.fontSize - normalSizes[index] * scale) < 0.1, 'Text must scale from its normal size');
  }
  const brand = measured[0].bounds;
  const toggle = await language.boundingBox();
  assert.ok(toggle && await isInViewport(language) && (brand.right <= toggle.x + 1 || brand.bottom <= toggle.y + 1
    || brand.left >= toggle.x + toggle.width - 1 || brand.top >= toggle.y + toggle.height - 1),
  'The complete brand and language switch must be visible without overlap');

  const boxes = await Promise.all(tabs.map(tab => tab.boundingBox()));
  for (const [index, box] of boxes.entries()) {
    assert.ok(box && box.width >= 48 && box.height >= 48 && await isInViewport(tabs[index]), `${names[index]} must be a visible touch target`);
    for (const [previous, other] of boxes.slice(0, index).entries()) {
      const horizontalOverlap = Math.min(box.x + box.width, other.x + other.width) - Math.max(box.x, other.x);
      const verticalOverlap = Math.min(box.y + box.height, other.y + other.height) - Math.max(box.y, other.y);
      assert.ok(horizontalOverlap <= 1 || verticalOverlap <= 1, 'Tab targets must not overlap');
      if (scale === 1 || verticalOverlap > 1) {
        assert.ok(Math.abs(box.y - other.y) <= 1 && Math.abs(box.height - other.height) <= 1
          && Math.abs(measured[index + 2].bounds.bottom - measured[previous + 2].bounds.bottom) <= 1,
        'Tabs in the same row must align');
      }
    }
  }
}

for (const [locale, names] of Object.entries({ en: ['Menu', 'Orders', 'Pickup'], rw: ['Ifunguro', 'Komande', 'Kwakira'] })) {
  test(`tab pages fit at normal and doubled text size in ${locale}`, async t => {
    const { page, errors } = await newPage(await newContext(t, 320, 568));
    if (locale === 'rw') {
      await page.goto(base + '/settings');
      await button(page, 'Kinyarwanda').click();
      await shown(page, 'Amagenamiterere');
    }
    const language = button(page, locale === 'rw' ? 'Guhitamo ururimi' : 'Language settings');
    for (const width of [320, 390, 430]) {
      await page.setViewportSize({ width, height: width === 320 ? 568 : 844 });
      let normalTitleTop;
      for (const [index, name] of names.entries()) {
        await page.goto(base);
        await shown(page, 'Double Smash');
        const tab = page.getByRole('tab', { name, exact: true });
        if (index > 0) await tab.click();
        const heading = page.getByRole('heading', { name, exact: true });
        await heading.waitFor();
        assert.equal(await tab.getAttribute('aria-selected'), 'true');
        const feature = button(page, /^Double Smash,/);
        const primary = index === 0 ? feature.getByText('Double Smash', { exact: true })
          : button(page, index === 1
            ? (locale === 'rw' ? 'Reba ibiribwa' : 'Browse the menu')
            : (locale === 'rw' ? 'Fungura komande' : 'Open orders'));
        await primary.waitFor();
        // Measure before assertions so each scale is reported even when the other layout fails.
        const tabs = names.map(label => page.getByRole('tab', { name: label, exact: true }));
        const brand = page.getByText('CrustCaper', { exact: true }).and(page.locator(':not([aria-hidden="true"] *)'));
        const words = [brand, heading, ...tabs.map((item, i) => item.getByText(names[i], { exact: true }))];
        const normalSizes = await Promise.all(words.map(word => word.evaluate(element => parseFloat(getComputedStyle(element).fontSize))));
        for (const scale of [1, 2]) {
          await t.test(`${name} ${width}px ${scale * 100}%`, async () => {
            if (scale === 2) {
              await doubleVisibleText(page);
              if (width === 320 && locale === 'rw') {
                await page.addStyleTag({ content: '[role="tab"] * { letter-spacing: 0.12em }' });
              }
            }
            await capture(page, `${width}-${locale}-${['menu', 'orders', 'pickup'][index]}`,
              scale === 1 ? 'default-100' : 'accessibility-200');
            await checkTabLayout(page, names, tabs, words, language, scale, normalSizes);
            if (scale === 1) {
              const { y } = await heading.boundingBox();
              normalTitleTop ??= y;
              assert.ok(Math.abs(y - normalTitleTop) <= 1, 'Page titles start at the same height on each tab');
            }
            assert.equal(await page.evaluate(() => document.documentElement.scrollWidth), width);
            if (width === 320 && scale === 1) {
              assert.ok(await isInViewport(primary), `${name}: first dish or primary action must be visible without scrolling`);
            }
          });
        }
      }
    }
    assert.deepEqual(errors, []);
  });
}

test('an expired quote keeps the selected future pickup window and requires a new review', async t => {
  const { page, errors } = await newPage(await newContext(t, 320, 568), 'installed');
  await fillCart(page);
  await reviewCheckout(page);
  const ledger = () => page.evaluate(() => JSON.parse(sessionStorage.getItem('crustcaper.demo.v1')));
  const before = await ledger();
  const [originalQuote] = before.quotes;
  const afterQuoteExpiry = Date.parse(originalQuote.expiresAt) + 1_000;
  assert.ok(afterQuoteExpiry < Date.parse(originalQuote.pickupStartsAt), 'Only the quote must reach its deadline');
  const jump = afterQuoteExpiry - await page.evaluate(() => Date.now());
  assert.ok(jump > 0);
  await page.clock.fastForward(jump);

  const alert = page.getByRole('alert').filter({ hasText: 'Your quote changed or expired. Review the order again.' });
  await alert.waitFor({ state: 'visible' });
  assert.equal(await isInViewport(alert), true, 'Checkout must surface expiration without scrolling');
  assert.equal(await button(page, /^Confirm 9,200 RWF/).count(), 0);
  const selection = page.getByRole('radiogroup', { name: 'Pickup time' }).getByRole('radio', { checked: true });
  assert.equal(await selection.count(), 1);
  assert.equal(await selection.isEnabled(), true);
  assert.equal(await page.getByLabel('Demo phone number', { exact: true }).inputValue(), '+250 700 000 000');
  assert.equal(await savedCartQuantity(page), 1);
  assert.equal(await lastOrderId(page), undefined);
  assert.deepEqual(await ledger(), before);

  await button(page, 'Review order').click();
  await shown(page, 'Included tax');
  const renewed = await ledger();
  assert.deepEqual(renewed.orders, []);
  assert.equal(renewed.quotes.length, 1);
  assert.notEqual(renewed.quotes[0].id, originalQuote.id);
  assert.equal(renewed.quotes[0].slotId, originalQuote.slotId);
  assert.deepEqual(renewed.quotes[0].lines, originalQuote.lines);
  assert.deepEqual(errors, []);
});

test('a failed quote write shows an actionable error, retains the cart and allows a retry', async t => {
  const { page, errors } = await newPage(await newContext(t, 320, 568));
  await fillCart(page);
  await button(page, 'Choose pickup time').click();
  await page.getByRole('radiogroup', { name: 'Pickup time' }).getByRole('radio').first().click();
  await button(page, 'Use demo number').click();
  await page.evaluate(() => {
    const setItem = Storage.prototype.setItem;
    window.restoreStorageForTest = () => { Storage.prototype.setItem = setItem; };
    Storage.prototype.setItem = function (key, value) {
      if (this === sessionStorage && key === 'crustcaper.demo.v1') throw new DOMException('Fixture quota', 'QuotaExceededError');
      return setItem.call(this, key, value);
    };
  });
  await button(page, 'Review order').click();
  const alert = page.getByRole('alert');
  await alert.waitFor();
  assert.equal(await isInViewport(alert), true, 'A customer needs to see why checkout stayed on the form');
  assert.equal(await alert.textContent(), 'Saved checkout data is unavailable. Try again.');
  assert.equal(await lastOrderId(page), undefined);
  await page.evaluate(() => window.restoreStorageForTest());
  await button(page, 'Review order').click();
  await button(page, /^Confirm 9,200 RWF/).click();
  await button(page, 'Simulate successful payment').click();
  await shown(page, 'Paid');
  assert.deepEqual(errors, []);
});

test('offline demo keeps the same amount through cart, quote, payment and the persisted order after repeated confirmation', async t => {
  const context = await newContext(t, 430, 820);
  const { page, errors } = await newPage(context);
  await button(page, /^Double Smash,/).click();
  await button(page, /Extra cheese/).click();
  await button(page, 'Add to cart · 9,700 RWF').click();
  await button(page, /^View cart/).click();
  await button(page, 'Add one Double Smash').click();
  await shown(page, '19,400 RWF');
  const failedRequests = [];
  page.on('requestfailed', request => failedRequests.push(request));
  await context.setOffline(true);
  try {
    await page.evaluate(() => new Promise((resolve, reject) => {
      const image = new Image();
      image.onload = () => reject(new Error('The uncached offline fixture unexpectedly loaded'));
      image.onerror = resolve;
      image.src = '/favicon.ico?offline-fixture';
    }));
    await reviewCheckout(page);
    const confirm = button(page, /^Confirm 19,400 RWF/);
    await confirm.evaluate(element => { element.click(); element.click(); });
    await shown(page, '19,400 RWF');
    await button(page, 'Simulate successful payment').click();
    await shown(page, 'Paid');
    await shown(page, '19,400 RWF');
    const ledger = await page.evaluate(() => JSON.parse(sessionStorage.getItem('crustcaper.demo.v1')));
    assert.equal(ledger.orders.length, 1);
    assert.equal(ledger.orders[0].attempts.length, 1);
    assert.equal(ledger.orders[0].order.total, 19400);
    const purchase = ledger.orders[0];
    assert.equal(purchase.order.lines.length, 1);
    const [{ soldItem, ...cartLine }] = purchase.order.lines;
    assert.deepEqual(cartLine, { sku: 'double-smash', modifierIds: ['extra-cheese'], quantity: 2, unitPrice: 9700 });
    const quoted = ledger.quotes.find(quote => quote.id === purchase.quoteId);
    assert.deepEqual(soldItem, quoted.lines[0].soldItem);
    assert.deepEqual(soldItem.ingredients.map(item => item.en), ['Toasted bun', 'Beef', 'Cheese', 'Pickled cucumber', 'House sauce']);
    assert.deepEqual(soldItem.modifiers.map(({ id, price }) => ({ id, price })), [{ id: 'extra-cheese', price: 500 }]);
    // An uncached image or font can fail offline, but ordering must not need a network request.
    const optionalAssetUrls = new Set(failedRequests.filter(request =>
      new URL(request.url()).origin === base
      && ['image', 'font'].includes(request.resourceType())
      && request.failure()?.errorText === 'net::ERR_INTERNET_DISCONNECTED').map(request => request.url()));
    assert.ok(optionalAssetUrls.has(`${base}/favicon.ico?offline-fixture`));
    assert.deepEqual(failedRequests.filter(request => !optionalAssetUrls.has(request.url())).map(request => request.url()), []);
    // Chromium can fetch the browser tab icon without emitting a Playwright page request.
    optionalAssetUrls.add(`${base}/favicon.ico`);
    assert.deepEqual(errors.filter(error => error.kind !== 'console'
      || error.message !== 'Failed to load resource: net::ERR_INTERNET_DISCONNECTED'
      || !optionalAssetUrls.has(error.url)), []);
  } finally {
    await context.setOffline(false);
  }
});

test('damaged demo journal recovers its pending payment without a new order', async t => {
  const { page, errors } = await newPage(await newContext(t));
  await fillCart(page);
  await confirmCheckout(page);
  const orderId = await lastOrderId(page);
  await page.evaluate(() => sessionStorage.setItem('crustcaper.checkout.v1', '{'));
  await page.reload();
  await shown(page, /This payment is being checked/);
  assert.equal(await lastOrderId(page), orderId);
  await page.evaluate(() => sessionStorage.removeItem('crustcaper.checkout.v1'));
  await page.reload();
  await shown(page, /This payment is being checked/);
  assert.equal(await lastOrderId(page), orderId);
  const orderCount = await page.evaluate(() => JSON.parse(sessionStorage.getItem('crustcaper.demo.v1')).orders.length);
  assert.equal(orderCount, 1);
  await button(page, 'Open existing demo payment').click();
  await button(page, 'Simulate successful payment').click();
  await shown(page, 'Paid');
  assert.equal(await lastOrderId(page), orderId);
  assert.deepEqual(errors, []);
});

test('a late payment requires a refund and does not produce a pickup code after reload', async t => {
  const { page, errors } = await newPage(await newContext(t));
  await fillCart(page);
  await confirmCheckout(page);
  const orderId = await lastOrderId(page);
  await page.clock.setFixedTime(new Date('2026-06-15T10:11:00Z'));
  await page.reload();
  await shown(page, 'Order cancelled');
  await button(page, 'Open existing demo payment').click();
  await button(page, 'Simulate successful payment').click();
  await shown(page, 'Refund pending');
  await page.reload();
  await shown(page, 'Refund pending');
  assert.equal(await lastOrderId(page), orderId);
  assert.equal(await page.getByText('Pickup code', { exact: true }).count(), 0);
  assert.equal(await button(page, 'Simulate preparation').count(), 0);
  assert.deepEqual(errors, []);
});
