/**
 * Bihar forms on the generic path — no adapter, dictionary only (docs/FORM_ENGINE.md §3, §6e).
 *
 * Bihar is the launch state. Its scholarship, pension, ration-card, police and BSSC forms have
 * no hand-written adapter yet, so these fixtures check that the dictionary alone gets their
 * common boxes right, in the Hindi and Bihar wording those portals use. The labels are typical
 * of the genre, not copied from one live portal: this file proves the vocabulary, not a portal.
 *
 * All customer values are synthetic.
 */
import { describe, expect, it } from 'vitest';
import { proposeMappings } from './mapper';
import { MAPPING_DICTIONARY } from './dictionary';
import { CUSTOMER_FIELD_KEYS } from '@assistigo/core';
import type { DetectedField } from './types';

let order = 0;

function field(overrides: Partial<DetectedField> & { signature: string }): DetectedField {
  return {
    tagName: 'input',
    inputType: 'text',
    name: null,
    id: null,
    placeholder: null,
    labelText: null,
    ariaLabel: null,
    nearbyText: null,
    sectionHeading: null,
    options: null,
    required: false,
    maxLength: null,
    pattern: null,
    accept: null,
    hasValue: false,
    visible: true,
    disabled: false,
    readOnly: false,
    frame: 0,
    order: order++,
    ...overrides,
  };
}

const select = (signature: string, labelText: string, sectionHeading: string | null = null) =>
  field({ signature, labelText, sectionHeading, tagName: 'select', inputType: 'select-one' });

const CUSTOMER: Record<string, string> = {
  'customer.full_name': 'Demo Kumari',
  'customer.father_name': 'Demo Prasad',
  'customer.mother_name': 'Demo Devi',
  'customer.date_of_birth': '1999-01-15',
  'customer.age': '27',
  'customer.mobile': '9900000001',
  'customer.address.village_town_city': 'Demo Gram',
  'customer.address.district': 'Patna',
  'customer.address.block': 'Demo Block',
  'customer.permanent_address.district': 'Gaya',
  'customer.permanent_address.block': 'Demo Permanent Block',
  'customer.ration_card': 'DEMO000000000001',
  'customer.bank.account_holder_name': 'Demo Kumari',
  'customer.bank.account_number': '000000000000',
  'customer.bank.ifsc': 'DEMO0000001',
  'customer.annual_income': '100000',
};

function mapped(fields: DetectedField[]): Record<string, string | null> {
  const { mappings } = proposeMappings({
    detection: {
      page: {
        origin: 'https://demo.assistigo.test',
        path: '/apply',
        title: 'Demo',
        blockedFrames: 0,
      },
      fields,
    },
    customerValues: CUSTOMER,
  });
  return Object.fromEntries(
    mappings.map((mapping) => [mapping.signature, mapping.customerField ?? null]),
  );
}

describe('Bihar forms — applicant and family, in Hindi', () => {
  it('maps the beneficiary wording of pension and welfare forms', () => {
    const result = mapped([
      field({ signature: 'a', labelText: 'लाभुक का नाम' }),
      field({ signature: 'b', labelText: 'आवेदिका का नाम' }),
      field({ signature: 'c', labelText: 'पिता/पति का नाम' }),
      field({ signature: 'd', labelText: 'माँ का नाम' }),
      field({ signature: 'e', labelText: 'जन्मतिथि' }),
      field({ signature: 'f', labelText: 'आयु (वर्ष में)', inputType: 'number' }),
      field({ signature: 'g', labelText: 'मो. नं.', inputType: 'tel' }),
    ]);
    expect(result).toMatchObject({
      a: 'customer.full_name',
      b: 'customer.full_name',
      c: 'customer.father_name',
      d: 'customer.mother_name',
      e: 'customer.date_of_birth',
      f: 'customer.age',
      g: 'customer.mobile',
    });
  });

  it("never puts the applicant's name in the head-of-family or account-holder box", () => {
    const result = mapped([
      field({ signature: 'a', labelText: 'परिवार के मुखिया का नाम' }),
      field({ signature: 'b', labelText: 'खाताधारी का नाम' }),
    ]);
    expect(result.a).not.toBe('customer.full_name');
    expect(result.b).toBe('customer.bank.account_holder_name');
  });

  it('reads कोटि as the reservation category, but not a post category', () => {
    const result = mapped([select('a', 'आरक्षण कोटि'), select('b', 'Post Category')]);
    expect(result.a).toBe('customer.category');
    expect(result.b).not.toBe('customer.category');
  });

  it('does not fill an age counted to a cut-off date, or an age limit', () => {
    const result = mapped([
      field({ signature: 'a', labelText: 'Age as on 01/08/2026' }),
      field({ signature: 'b', labelText: 'अधिकतम आयु सीमा' }),
    ]);
    expect(result.a).not.toBe('customer.age');
    expect(result.b).not.toBe('customer.age');
  });
});

describe('Bihar forms — address', () => {
  it('maps the rural address chain in Bihar spelling', () => {
    const result = mapped([
      field({ signature: 'a', labelText: 'गांव का नाम' }),
      field({ signature: 'b', labelText: 'टोला' }),
      field({ signature: 'c', labelText: 'पोस्ट ऑफिस' }),
      select('d', 'प्रखण्ड'),
      select('e', 'थाना'),
      select('f', 'जिले का नाम'),
      field({ signature: 'g', labelText: 'वार्ड नं.' }),
    ]);
    expect(result).toMatchObject({
      a: 'customer.address.village_town_city',
      b: 'customer.address.street',
      c: 'customer.address.post_office',
      d: 'customer.address.block',
      e: 'customer.address.police_station',
      f: 'customer.address.district',
      g: 'customer.address.ward',
    });
  });

  it('places bare boxes under a permanent-address heading in the permanent block', () => {
    const { mappings } = proposeMappings({
      detection: {
        page: { origin: 'https://demo.assistigo.test', path: '/', title: 'Demo', blockedFrames: 0 },
        fields: [
          select('present-district', 'जिला', 'वर्तमान पता'),
          select('perm-district', 'जिला', 'स्थायी पता'),
          select('perm-block', 'Block', 'Permanent Address'),
          select('perm-block-hi', 'प्रखंड', 'स्थाई पता'),
        ],
      },
      customerValues: CUSTOMER,
    });
    const by = Object.fromEntries(mappings.map((mapping) => [mapping.signature, mapping]));

    expect(by['present-district']?.customerField).toBe('customer.address.district');
    expect(by['perm-district']?.customerField).toBe('customer.permanent_address.district');
    expect(by['perm-block']?.customerField).toBe('customer.permanent_address.block');
    expect(by['perm-block-hi']?.customerField).toBe('customer.permanent_address.block');
    // Placed by heading alone, so the operator confirms it.
    expect(by['perm-district']?.confidence).toBeLessThan(0.9);
    expect(by['perm-district']?.reviewRequired).toBe(true);
  });

  it('maps permanent boxes that name their block in their own label', () => {
    const result = mapped([
      field({ signature: 'a', labelText: 'Permanent Post Office' }),
      select('b', 'स्थायी प्रखंड'),
      field({ signature: 'c', labelText: 'स्थायी पता - ग्राम/मोहल्ला' }),
    ]);
    expect(result).toMatchObject({
      a: 'customer.permanent_address.post_office',
      b: 'customer.permanent_address.block',
      c: 'customer.permanent_address.village_town_city',
    });
  });

  it('leaves a box that says "present" in the present block, whatever the heading says', () => {
    const result = mapped([select('a', 'Present District', 'Permanent Address')]);
    expect(result.a).toBe('customer.address.district');
  });

  it('decides nothing from a heading that names both blocks', () => {
    const result = mapped([select('a', 'District', 'Present and Permanent Address')]);
    expect(result.a).toBe('customer.address.district');
  });
});

describe('Bihar forms — identity, education, bank and income', () => {
  it('maps the ration card number, now that it is not mistaken for a payment card', () => {
    const { mappings } = proposeMappings({
      detection: {
        page: { origin: 'https://demo.assistigo.test', path: '/', title: 'Demo', blockedFrames: 0 },
        fields: [
          field({ signature: 'a', labelText: 'राशन कार्ड संख्या' }),
          field({ signature: 'b', labelText: 'Ration Card Number', name: 'rationCardNo' }),
        ],
      },
      customerValues: CUSTOMER,
    });
    for (const mapping of mappings) {
      expect(mapping.customerField).toBe('customer.ration_card');
      expect(mapping.safetyClass).toBe('normal');
    }
  });

  it('keeps the ration-card type and member boxes off the card number', () => {
    const result = mapped([
      select('a', 'राशन कार्ड का प्रकार'),
      field({ signature: 'b', labelText: 'Ration Card Member Name' }),
    ]);
    expect(result.a).not.toBe('customer.ration_card');
    expect(result.b).not.toBe('customer.ration_card');
  });

  it('never fills a Bihar Board roll code with the roll number', () => {
    const result = mapped([
      field({ signature: 'a', labelText: 'मैट्रिक रोल नंबर' }),
      field({ signature: 'b', labelText: 'Matric Roll Code' }),
      field({ signature: 'c', labelText: 'इंटर रोल नंबर' }),
      field({ signature: 'd', labelText: 'Inter Roll Code', name: 'rollcode12' }),
    ]);
    expect(result.a).toBe('customer.education.class10.roll_number');
    expect(result.b).not.toBe('customer.education.class10.roll_number');
    expect(result.c).toBe('customer.education.class12.roll_number');
    expect(result.d).not.toBe('customer.education.class12.roll_number');
  });

  it('does not put an Aadhaar number in an Aadhaar-linked mobile box', () => {
    const result = mapped([
      field({ signature: 'a', labelText: 'आधार से जुड़ा मोबाइल नंबर', inputType: 'tel' }),
      field({ signature: 'b', labelText: 'आधार संख्या' }),
    ]);
    expect(result.a).toBe('customer.mobile');
    expect(result.b).toBe('customer.aadhaar');
  });

  it('never fills the passport-size photo box with a passport number', () => {
    const result = mapped([field({ signature: 'a', labelText: 'Passport Size Photo Number' })]);
    expect(result.a).not.toBe('customer.passport');
  });

  it('keeps annual income out of a monthly income box', () => {
    const result = mapped([
      field({ signature: 'a', labelText: 'वार्षिक पारिवारिक आय' }),
      field({ signature: 'b', labelText: 'मासिक आय' }),
    ]);
    expect(result.a).toBe('customer.annual_income');
    expect(result.b).not.toBe('customer.annual_income');
  });

  it('maps the bank block in Hindi', () => {
    const result = mapped([
      field({ signature: 'a', labelText: 'बैंक खाता संख्या' }),
      field({ signature: 'b', labelText: 'आईएफएससी कोड' }),
      field({ signature: 'c', labelText: 'बैंक का नाम' }),
    ]);
    expect(result).toMatchObject({
      a: 'customer.bank.account_number',
      b: 'customer.bank.ifsc',
      c: 'customer.bank.name',
    });
  });
});

describe('dictionary — derived permanent-address entries', () => {
  it('only ever names customer fields that exist in the registry', () => {
    const known = new Set(CUSTOMER_FIELD_KEYS);
    for (const entry of MAPPING_DICTIONARY) {
      expect(known.has(entry.customerField), entry.customerField).toBe(true);
    }
  });

  it('has exactly one entry per customer field', () => {
    const keys = MAPPING_DICTIONARY.map((entry) => entry.customerField);
    expect(new Set(keys).size).toBe(keys.length);
  });

  it('gives every current-address part a permanent twin', () => {
    const keys = new Set(MAPPING_DICTIONARY.map((entry) => entry.customerField));
    for (const key of keys) {
      if (!key.startsWith('customer.address.')) continue;
      const twin = key.replace('customer.address.', 'customer.permanent_address.');
      expect(keys.has(twin), twin).toBe(true);
    }
  });
});
