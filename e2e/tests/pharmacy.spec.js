/**
 * Medicine search and pharmacy orders, end to end, with the pharmacy and the patient each in their own
 * browser: the pharmacy stocks a medicine, the patient finds it and orders it, the pharmacy quotes,
 * the patient accepts the price, the pharmacy prepares and hands it over (stock goes down), and the
 * patient records the purchase as an expense. Synthetic pharmacy, medicine and people only.
 */
import { expect, expectAccessible, field, fixture, resetData, test } from '../support/fixtures.js';

test.beforeEach(async () => {
  await resetData();
});

test('a patient finds a stocked medicine, orders it, and the pharmacy quotes and dispenses it', async ({ openAs }) => {
  const shop = await fixture('POST', '/organization', { type: 'pharmacy', name: 'Synthetic Corner Pharmacy' });
  await fixture('POST', '/medicine', { genericName: 'Syntheticol', strength: '250 mg' });
  const pharmacy = await openAs({ email: shop.ownerEmail, password: shop.password });
  const patient = await openAs(await fixture('POST', '/users', { roles: ['patient'], name: 'Synthetic Order Patient' }));

  // The pharmacy adds the medicine to its inventory with a price and opening stock.
  await pharmacy.goto(`/org/${shop.id}/inventory`);
  await pharmacy.getByRole('button', { name: 'Add product' }).click();
  const add = pharmacy.getByRole('dialog', { name: 'Add a product' });
  await field(add, 'Medicine').fill('Synthet');
  await add.getByRole('button', { name: /Syntheticol/ }).click();
  await add.getByRole('spinbutton', { name: 'Price per unit (Rs.)' }).fill('12.50');
  await add.getByRole('spinbutton', { name: 'Opening stock (units)' }).fill('40');
  await add.getByRole('button', { name: 'Add product' }).click();
  await expect(add).toBeHidden();
  await expect(pharmacy.getByRole('cell', { name: /^Syntheticol/ })).toBeVisible();
  await expectAccessible(pharmacy, 'inventory');

  // The patient searches for it, sees the pharmacy that stocks it, and orders one unit for pickup.
  await patient.goto('/medicines');
  await patient.getByRole('textbox', { name: 'Generic or brand name' }).fill('Syntheticol');
  await patient.getByRole('link', { name: /Syntheticol/ }).click();
  await expect(patient.getByRole('link', { name: 'Synthetic Corner Pharmacy' })).toBeVisible();
  await expectAccessible(patient, 'medicine detail');
  await patient.getByRole('link', { name: 'Order', exact: true }).click();
  await expect(patient.getByRole('heading', { name: 'Order from Synthetic Corner Pharmacy' })).toBeVisible();
  await expect(patient.getByText(/Syntheticol/).first()).toBeVisible();
  await expect(patient.getByText(/This is not the final price/)).toBeVisible();
  await expectAccessible(patient, 'new order');
  await patient.getByRole('button', { name: 'Send order request' }).click();
  await expect(patient).toHaveURL(/\/patient\/orders\/[a-f0-9]{24}$/);
  const orderPath = new URL(patient.url()).pathname;

  // The pharmacy prices it from its inventory.
  await pharmacy.goto(`/org/${shop.id}/orders`);
  await pharmacy.getByRole('button', { name: /^Open order / }).click();
  await expectAccessible(pharmacy, 'order to quote');
  await pharmacy.getByRole('button', { name: 'Send quote' }).click();
  await expect(pharmacy.getByText('Waiting for the patient')).toBeVisible();

  // The patient accepts the quoted price.
  await patient.reload();
  await expect(patient.getByText('Please review the price')).toBeVisible();
  await expect(patient.getByText(/12\.50/).first()).toBeVisible();
  await patient.getByRole('button', { name: 'Confirm order' }).click();
  await expect(patient.getByText('Please review the price')).toBeHidden();

  // The pharmacy prepares the order and hands it over.
  await pharmacy.reload();
  await pharmacy.getByRole('button', { name: 'Start preparing' }).click();
  await pharmacy.getByRole('button', { name: 'Mark ready' }).click();
  await pharmacy.getByRole('button', { name: 'Dispense' }).click();
  const handOver = pharmacy.getByRole('dialog', { name: /^Hand over order/ });
  await expect(handOver.getByRole('button', { name: 'Record as dispensed' })).toBeDisabled();
  await handOver.getByRole('checkbox', { name: /I am the pharmacist handing over this order/ }).check();
  await handOver.getByRole('button', { name: 'Record as dispensed' }).click();
  await expect(handOver).toBeHidden();
  await expect(pharmacy.getByText('Dispensed').first()).toBeVisible();

  // Dispensing took one unit out of stock.
  await pharmacy.goto(`/org/${shop.id}/inventory`);
  await expect(pharmacy.getByRole('row', { name: /Syntheticol/ })).toContainText('39 tablet(s)');

  // The patient sees the completed order and adds what they paid to their expenses.
  await patient.goto(orderPath);
  await expect(patient.getByText('Completed').first()).toBeVisible();
  await patient.getByRole('button', { name: 'Add to my expenses' }).click();
  await expect(patient.getByText(/In your expenses:/)).toBeVisible();
  await patient.getByRole('link', { name: 'View expenses' }).click();
  await expect(patient.getByText(/12\.50/).first()).toBeVisible();
  await expectAccessible(patient, 'expenses after an order');
});
