/**
 * The firm's HMRC agent identifiers, as they appear on form 64-8.
 *
 * Each firm is registered with HMRC separately, so these must never be shared
 * or defaulted between firms — an authorisation carrying the wrong agent codes
 * would give HMRC access to the wrong practice. A firm with no `agent648` block
 * simply cannot offer 64-8 on its engagements.
 */
export interface Agent648Config {
  /** Self Assessment agent code, e.g. 1319LR. */
  saCode: string;
  /** Corporation Tax agent code, e.g. H6558B. */
  ctCode: string;
  /** Agent Government Gateway identifier (online access). */
  gatewayId: string;
  /** PAYE agent ID code. */
  payeAgentId: string;
}

export interface FirmConfig {
  slug: string;
  name: string;
  legalName: string;
  companyNumber: string;
  address: string;
  city: string;
  postcode: string;
  phone: string;
  footerTel: string;
  footerMobile: string;
  footerFax: string;
  email: string;
  website: string;
  logo: string;
  signatureImg: string;
  regBody: string;
  regBodies: string[];
  regStatement: string;
  /** Letterhead strap-line (defaults to "Truly Professional"). */
  tagline?: string;
  /** Practising registration number shown in the letterhead, e.g. ACCA 5371891. */
  regNumber?: string;
  /** Label for the letterhead registration line, e.g. "ACCA" → "ACCA Registration No. …". Defaults to regBody. */
  regNumberLabel?: string;
  /** Footer contact line shows the fax number (true) instead of the mobile (false/undefined). */
  footerShowFax?: boolean;
  partnerName: string;
  partnerName2?: string;
  partnerTitle: string;
  /** Selectable acting partners for THIS firm (drives the partner dropdown). */
  partners?: string[];
  partnerDesignation?: string;
  partnerDesignation2?: string;
  mtdEmail: string;
  nestOrgName: string;
  nestDelegateId: string;
  gradient: string;
  accentColor: string;
  description: string;
  /** Information Commissioner's Office registration number. Printed in the letter's data clause once recorded; absent = not printed. */
  icoNumber?: string;
  /** HMRC agent codes for form 64-8. Absent = this firm cannot issue a 64-8. */
  agent648?: Agent648Config;
}

export const FIRMS: Record<string, FirmConfig> = {
  gns: {
    slug: 'gns',
    name: 'GNS Associates',
    legalName: 'GNS Associates Limited',
    icoNumber: 'ZA283845',
    companyNumber: '08086819',
    address: 'Boundary House, Cricket Field Road',
    city: 'Uxbridge',
    postcode: 'UB8 1QG',
    phone: '020 8090 2604',
    footerTel: '020 8090 2604',
    footerMobile: '020 8090 2604',
    footerFax: '020 8090 2604',
    email: 'info@gnsassociates.co.uk',
    website: 'www.gnsassociates.co.uk',
    logo: '/logos/gns.png',
    signatureImg: '/logos/gns-signature.png',
    regBody: 'ICAEW',
    regBodies: ['ICAEW', 'ACCA', 'CIOT'],
    /* The practice's ICAEW firm registration. It used to carry an ACCA number
       and an ACCA label here, which put the wrong body and the wrong number on
       every letterhead the number appears on. */
    regNumber: 'C008861286',
    regNumberLabel: 'ICAEW',
    footerShowFax: true,
    regStatement: 'GNS Associates Limited, Chartered Accountants (ICAEW, ACCA, CIOT). Registered in England and Wales, Company Registration No: 08086819.',
    partnerName: 'Lekh Nath Ghimire',
    partnerDesignation: 'FCCA, ACA, CTA, MBA',
    partnerTitle: 'For and on behalf of GNS Associates Limited',
    partners: ['Lekh Nath Ghimire', 'Subash Ghimire'],
    mtdEmail: 'sg@gnsassociates.co.uk',
    nestOrgName: 'GNS Associates Ltd',
    nestDelegateId: 'TPA008702283',
    gradient: 'from-red-700 to-blue-900',
    accentColor: '#cc2229',
    description: 'Chartered Accountants providing comprehensive accounting, tax, and compliance services for businesses across the UK.',
    agent648: {
      saCode: '1319LR',
      ctCode: 'H6558B',
      gatewayId: 'GNSAssociate-T29GTG2XQMUD',
      payeAgentId: 'HT1865',
    },
  },
  llp: {
    slug: 'llp',
    name: 'GNS Associates UK LLP',
    legalName: 'GNS Associates UK LLP',
    icoNumber: 'ZB895765',
    companyNumber: 'OC428532',
    address: 'Boundary House, Cricket Field Road',
    city: 'Uxbridge',
    postcode: 'UB8 1QG',
    phone: '020 8090 2604',
    footerTel: '020 8090 2604',
    footerMobile: '020 8090 2604',
    footerFax: '020 8090 2604',
    email: 'info@gnsassociates.co.uk',
    website: 'www.gnsassociates.co.uk',
    logo: '/logos/gns.png',
    signatureImg: '/logos/gns-signature.png',
    regBody: 'ACCA',
    regBodies: ['ACCA'],
    regStatement: 'GNS Associates UK LLP, Chartered Certified Accountants (ACCA). A Limited Liability Partnership registered in England and Wales, Registration No: OC428532.',
    tagline: 'Truly Professional',
    regNumber: '5371891',
    regNumberLabel: 'ACCA',
    footerShowFax: false,
    partnerName: 'Mahesh Giri',
    partnerDesignation: 'FCCA, MA',
    partnerName2: 'Subash Ghimire',
    partnerDesignation2: 'FCCA, MBA',
    partnerTitle: 'Partner',
    partners: ['Mahesh Giri', 'Subash Ghimire'],
    mtdEmail: 'sg@gnsassociates.co.uk',
    nestOrgName: 'GNS Associates Ltd',
    nestDelegateId: 'TPA008702283',
    gradient: 'from-indigo-700 to-blue-900',
    accentColor: '#1e3a8a',
    description: 'Partnership-focused accounting, tax planning, and business advisory services for businesses across the UK.',
    agent648: {
      saCode: '2904RD',
      ctCode: 'H7698B',
      gatewayId: 'F3MBHIDTA1U7-UAWPX6DQBF8C',
      payeAgentId: 'HZ0824',
    },
  },
  // Galaxy has no `agent648` block: its HMRC agent codes have not been supplied,
  // and guessing or borrowing another firm's would misdirect the authorisation.
  // Add the block here and 64-8 becomes available for Galaxy automatically.
  galaxy: {
    slug: 'galaxy',
    name: 'Galaxy GNS Accountants',
    legalName: 'GALAXY GNS ACCOUNTANTS LTD',
    companyNumber: '07965573',
    address: '1-3 Uxbridge Road',
    city: 'Hayes',
    postcode: 'UB4 0JN',
    phone: '020 8090 2604',
    footerTel: '020 8090 2604',
    footerMobile: '020 8090 2604',
    footerFax: '020 8090 2604',
    email: 'info@gnsassociates.co.uk',
    website: 'www.gnsassociates.co.uk',
    logo: '/logos/gns.png',
    signatureImg: '/logos/gns-signature.png',
    regBody: 'ICAEW',
    regBodies: ['ICAEW', 'ACCA', 'CIOT'],
    footerShowFax: true,
    regStatement: 'GALAXY GNS ACCOUNTANTS LTD, Chartered Accountants (ICAEW, ACCA, CIOT). Registered in England and Wales, Company Registration No: 07965573.',
    partnerName: 'Lekh Nath Ghimire',
    partnerDesignation: 'FCCA, ACA, CTA, MBA',
    partnerTitle: 'Director',
    // Galaxy letters are signed by Lekh Nath Ghimire only, for now (partner decision, Dec 2026).
    partners: ['Lekh Nath Ghimire'],
    mtdEmail: 'sg@gnsassociates.co.uk',
    nestOrgName: 'Galaxy GNS Accountants Ltd',
    nestDelegateId: '',
    gradient: 'from-violet-600 to-purple-900',
    accentColor: '#7c3aed',
    description: 'Chartered Accountants providing accounting, tax, and compliance services for businesses across the UK.',
  },
};

export function getFirm(slug: string): FirmConfig {
  return (FIRMS[slug] ?? FIRMS['gns']) as FirmConfig;
}

// entityId in DB is a UUID — map by checking the company number stored against entities table.
// As a fallback, returns GNS (first firm). Used when we only have an entityId, not a slug.
export function getFirmByEntityId(_entityId: string): FirmConfig {
  return FIRMS['gns'] as FirmConfig;
}
