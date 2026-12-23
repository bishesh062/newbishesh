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

test('a patient orders a prescription-only medicine against their prescription, and the pharmacy fulfils that line', async ({ openAs }) => {
  const shop = await fixture('POST', '/organization', { type: 'pharmacy', name: 'Synthetic Prescription Pharmacy' });
  const medicine = await fixture('POST', '/medicine', { genericName: 'Amoxisynth', strength: '500 mg', form: 'capsule', requiresPrescription: true });
  await fixture('POST', '/inventory', { orgId: shop.id, ownerEmail: shop.ownerEmail, medicineId: medicine.id, unit: 'capsule', price: 8, quantity: 30 });
  const patientAccount = await fixture('POST', '/users', { roles: ['patient'], name: 'Synthetic Rx Patient' });
  const rx = await fixture('POST', '/prescription', {
    patientEmail: patientAccount.email,
    items: [{ name: 'Amoxisynth', strength: '500 mg', form: 'capsule', dose: '1 capsule', frequency: 'three times a day', durationDays: 5, quantity: '15 capsules' }],
  });
  const patient = await openAs(patientAccount);
  const pharmacy = await openAs({ email: shop.ownerEmail, password: shop.password });

  // The patient starts from the prescription and chooses the pharmacy.
  await patient.goto('/patient/prescriptions');
  await patient.getByRole('button', { name: /^Open prescription / }).click();
  await patient.getByRole('link', { name: 'Order from a pharmacy' }).click();
  await patient.getByRole('textbox', { name: 'Search verified pharmacies' }).fill('Synthetic Prescription');
  await patient.getByRole('listitem').filter({ hasText: 'Synthetic Prescription Pharmacy' }).getByRole('button', { name: 'Choose' }).click();
  await expect(patient.getByRole('heading', { name: 'Order from Synthetic Prescription Pharmacy' })).toBeVisible();

  // A prescription-only medicine cannot be added without the prescription ...
  await patient.getByRole('textbox', { name: 'Add a medicine that does not need a prescription' }).fill('Amoxisynth');
  await expect(patient.getByText('Nothing found. Prescription medicines are added from your prescription.')).toBeVisible();

  // ... but the prescription is attached already, and the patient is told the pharmacy will read it.
  await expect(patient.getByRole('checkbox', { name: new RegExp(rx.referenceCode) })).toBeChecked();
  await expect(patient.getByText('This pharmacy will see the prescription')).toBeVisible();
  await expectAccessible(patient, 'order with a prescription');
  await patient.getByRole('button', { name: 'Send order request' }).click();
  await expect(patient).toHaveURL(/\/patient\/orders\/[a-f0-9]{24}$/);
  const orderPath = new URL(patient.url()).pathname;

  // The pharmacy reads the prescription and quotes a product for its first line.
  await pharmacy.goto(`/org/${shop.id}/orders`);
  await pharmacy.getByRole('button', { name: /^Open order / }).click();
  await expect(pharmacy.getByRole('heading', { name: 'Attached prescription' })).toBeVisible();
  await expect(pharmacy.getByRole('combobox', { name: 'Fulfils prescription line' })).toHaveValue('0');
  await field(pharmacy, 'Product').fill('Amoxi');
  await pharmacy.getByRole('button', { name: /^Amoxisynth/ }).click();
  await pharmacy.getByRole('spinbutton', { name: 'Quantity' }).fill('15');
  await expectAccessible(pharmacy, 'quote against a prescription');
  await pharmacy.getByRole('button', { name: 'Send quote' }).click();
  await expect(pharmacy.getByText('Waiting for the patient')).toBeVisible();

  // The patient confirms the price; the pharmacy hands it over, which checks the prescription again.
  await patient.goto(orderPath);
  await expect(patient.getByText(/120\.00/).first()).toBeVisible();
  await patient.getByRole('button', { name: 'Confirm order' }).click();
  await expect(patient.getByText('Please review the price')).toBeHidden();

  await pharmacy.reload();
  await pharmacy.getByRole('button', { name: 'Start preparing' }).click();
  await pharmacy.getByRole('button', { name: 'Mark ready' }).click();
  await pharmacy.getByRole('button', { name: 'Dispense' }).click();
  const handOver = pharmacy.getByRole('dialog', { name: /^Hand over order/ });
  await handOver.getByRole('checkbox', { name: /I am the pharmacist handing over this order/ }).check();
  await handOver.getByRole('button', { name: 'Record as dispensed' }).click();
  await expect(handOver).toBeHidden();
  await expect(pharmacy.getByText('Dispensed').first()).toBeVisible();

  await pharmacy.goto(`/org/${shop.id}/inventory`);
  await expect(pharmacy.getByRole('row', { name: /Amoxisynth/ })).toContainText('15 capsule(s)');
});
