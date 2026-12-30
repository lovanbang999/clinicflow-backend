import { Prisma } from '@prisma/client';
import { translateResponse } from './translate-response';

const texts = new Map([
  ['svc-1', { en: { name: 'Cardiology', description: null } }],
]);
const invoice = {
  id: 'inv-1',
  items: [
    {
      id: 'item-1',
      itemName: 'Khám tim mạch',
      unitPrice: new Prisma.Decimal(300000),
      service: { id: 'svc-1', name: 'Khám tim mạch', description: 'Tim' },
    },
  ],
  createdAt: new Date('2026-12-28'),
};

describe('translateResponse', () => {
  it('translates the catalogue but not the name written on the invoice', () => {
    const [item] = translateResponse(invoice, texts, 'en').items;
    expect(item.service.name).toBe('Cardiology');
    expect(item.itemName).toBe('Khám tim mạch');
  });

  it('translates the name of an ordered service', () => {
    const order = {
      id: 'o-1',
      serviceId: 'svc-1',
      serviceName: 'Khám tim mạch',
    };
    expect(translateResponse(order, texts, 'en').serviceName).toBe(
      'Cardiology',
    );
    expect(translateResponse(order, texts, 'vi').serviceName).toBe(
      'Khám tim mạch',
    );
  });

  it('shows Vietnamese where a text has no translation', () => {
    const [item] = translateResponse(invoice, texts, 'en').items;
    expect(item.service.description).toBe('Tim');
  });

  it('leaves dates, amounts and the original alone', () => {
    const copy = translateResponse(invoice, texts, 'en');
    expect(copy.createdAt).toBe(invoice.createdAt);
    expect(copy.items[0].unitPrice).toBe(invoice.items[0].unitPrice);
    expect(invoice.items[0].service.name).toBe('Khám tim mạch');
  });

  it('gives editors the texts of every language', () => {
    const service = { id: 'svc-1', name: 'Khám tim mạch', description: 'Tim' };
    expect(translateResponse(service, texts, 'en', true)).toEqual({
      id: 'svc-1',
      name: 'Cardiology',
      description: 'Tim',
      translations: {
        vi: { name: 'Khám tim mạch', description: 'Tim' },
        en: { name: 'Cardiology', description: null },
      },
    });
  });
});
