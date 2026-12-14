import { buildModel } from '../../engine/model.js';

// Synthetic businesses and identifiers. Keep the fixture on the same schema as production.
const asOf = '2026-12-13';
const common = { description: 'Restaurant', zipcode: '10003', premisescounty: 'NEW YORK' };
const site = (x, y) => ({ type: 'Point', coordinates: [x, y] });
const company = { dba: 'Sample Lantern', legalname: 'Sample Lantern LLC' };
export const model = buildModel({
  asOf,
  sources: [{ key: 'sla_pending', name: 'Sample filings', publisher: 'Local fixture',
    dataset_id: 'sample', page_url: '', updated_at: asOf, fetched_at: asOf, rows: 2 }],
  slaPending: [company, { dba: 'Sample Clover', legalname: 'Sample Foods LLC' }].map((row, i) => ({
    ...common, ...row, application_id: 'testP' + i, status: 'Under Review',
    received_date: i ? '2026-11-16' : asOf, actual_address_of_premises: (10 + i) + ' Sample St',
    georeference: site(-73.99, 40.73)
  })),
  slaActive: [company, { dba: 'Sample Clover', legalname: 'Example Inc' }, company].map((row, i) => ({
    ...common, ...row, licensepermitid: 'testA' + i, originalissuedate: '2024-10-01',
    actualaddressofpremises: (20 + i) + ' Sample Ave', georeference: site(-74 + .01 * i, 40.72)
  }))
});
