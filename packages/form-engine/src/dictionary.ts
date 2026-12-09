/**
 * Rules-based field mapping dictionary.
 * Master spec §14.4, §8.4 — Indian portal forms label the same field in English, Hindi,
 * Hinglish, abbreviations and portal-specific jargon.
 *
 * This is priority 4 in the resolution order (docs/FORM_ENGINE.md §3): it runs when no adapter,
 * organization override or confirmed history matches. It is deliberately conservative — a
 * confident wrong mapping is worse than no mapping, because the operator may not notice.
 *
 * `negative` is what makes that work. "Name" alone is ambiguous on an Indian form; "Father's
 * Name", "Mother's Name" and "Name of School" are all near-matches for `customer.full_name`
 * unless the entry explicitly rejects them.
 */

export type DictionaryEntry = {
  customerField: string;
  /** Phrases that appear in a visible label, placeholder or aria-label. */
  synonyms: readonly string[];
  /** Tokens that appear in `name`/`id` attributes. Matched as whole words after normalisation. */
  attributes?: readonly string[];
  /** If any of these appear anywhere in the field's text, this candidate is rejected outright. */
  negative?: readonly string[];
  /** Input types this field is compatible with. A mismatch halves the score. */
  inputTypes?: readonly string[];
  /**
   * Match only on the field's own naming — never on nearby text or the section heading.
   *
   * For entries whose synonyms are container words. "Address" as a section heading sits above
   * ten other fields, so without this every dropdown inside a "Present Address" fieldset gets
   * proposed as the printed-address blob, and the operator's review list fills with noise that
   * hides the mappings that are actually wrong.
   */
  ownTextOnly?: boolean;
  /** Named transform applied to the customer value before filling. */
  transform?: string;
};

/** Words that turn a bare "name" into somebody else's name. */
const OTHER_PERSON = [
  'father',
  'mother',
  'spouse',
  'husband',
  'wife',
  'guardian',
  'nominee',
  'applicant father',
  'pita',
  'mata',
  'पिता',
  'माता',
  'पति',
  'पत्नी',
  'अभिभावक',
] as const;

/** Words that mean "the name of an institution or place", not a person. */
const NOT_A_PERSON = [
  'school',
  'college',
  'university',
  'board',
  'institute',
  'bank',
  'branch',
  'company',
  'employer',
  'village',
  'city',
  'town',
  'district',
  'state',
  'country',
  'course',
  'exam',
  'scheme',
  'user',
  'username',
  'login',
  'file',
  'document',
  // Hindi: "का नाम" follows these as often as it follows a person ("गांव का नाम").
  'गाँव',
  'गांव',
  'ग्राम',
  'शहर',
  'मोहल्ला',
  'टोला',
  'जिला',
  'जिले',
  'प्रखंड',
  'प्रखण्ड',
  'अंचल',
  'पंचायत',
  'थाना',
  'डाकघर',
  'राज्य',
  'विद्यालय',
  'महाविद्यालय',
  'स्कूल',
  'संस्थान',
  'विश्वविद्यालय',
  'बोर्ड',
  'बैंक',
  'शाखा',
  'योजना',
  'पद',
  'परीक्षा',
  'कंपनी',
  'नियोक्ता',
] as const;

const BASE_DICTIONARY: readonly DictionaryEntry[] = [
  // --- personal ------------------------------------------------------------
  {
    customerField: 'customer.full_name',
    synonyms: [
      'full name',
      'name',
      'applicant name',
      'name of applicant',
      'candidate name',
      'name of candidate',
      'student name',
      'name of student',
      'beneficiary name',
      'your name',
      'नाम',
      'पूरा नाम',
      'आवेदक का नाम',
      'अभ्यर्थी का नाम',
      'छात्र का नाम',
      // Bihar welfare and pension forms: लाभुक (beneficiary), आवेदिका (female applicant).
      'आवेदिका का नाम',
      'लाभुक का नाम',
      'लाभार्थी का नाम',
      'प्रार्थी का नाम',
      'छात्रा का नाम',
      'name in english',
      'नाम अंग्रेजी में',
    ],
    attributes: ['fullname', 'full name', 'applicant name', 'candidate name', 'name', 'aname'],
    // "Have you ever changed your name?" is a yes/no question about the name, not the name box.
    negative: [
      ...OTHER_PERSON,
      ...NOT_A_PERSON,
      'changed',
      'change of name',
      'name change',
      // Ration-card forms ask for the head of family, who is often not the applicant.
      'head of family',
      'मुखिया',
      'account holder',
      'खाताधारी',
      'खाता धारक',
      'hindi',
      'हिंदी',
      'हिन्दी',
    ],
    inputTypes: ['text'],
  },
  {
    customerField: 'customer.full_name_hi',
    synonyms: ['name in hindi', 'नाम हिंदी में', 'हिंदी में नाम', 'applicant name in hindi'],
    attributes: ['name hindi', 'hindi name', 'namehindi'],
    negative: [...OTHER_PERSON],
    inputTypes: ['text'],
  },
  {
    customerField: 'customer.father_name',
    synonyms: [
      "father's name",
      'father name',
      'name of father',
      'fathers name',
      'father husband name',
      "father's / husband's name",
      'पिता का नाम',
      'पिता जी का नाम',
      'पिता पति का नाम',
    ],
    attributes: ['fathername', 'father name', 'fname', 'father'],
    negative: ['mother', 'माता', 'hindi', 'हिंदी', 'हिन्दी'],
    inputTypes: ['text'],
  },
  {
    customerField: 'customer.father_name_hi',
    synonyms: [
      "father's name in hindi",
      'father name in hindi',
      'name of father in hindi',
      'पिता का नाम हिंदी में',
      'पिता का नाम (हिंदी)',
    ],
    attributes: ['father name hindi', 'fathernamehindi', 'father hindi name'],
    negative: ['mother', 'माता'],
    inputTypes: ['text'],
  },
  {
    customerField: 'customer.mother_name',
    synonyms: [
      "mother's name",
      'mother name',
      'name of mother',
      'mothers name',
      'माता का नाम',
      'माँ का नाम',
      'माता जी का नाम',
    ],
    attributes: ['mothername', 'mother name', 'mname', 'mother'],
    negative: ['father', 'पिता', 'hindi', 'हिंदी', 'हिन्दी'],
    inputTypes: ['text'],
  },
  {
    customerField: 'customer.mother_name_hi',
    synonyms: [
      "mother's name in hindi",
      'mother name in hindi',
      'name of mother in hindi',
      'माता का नाम हिंदी में',
      'माता का नाम (हिंदी)',
    ],
    attributes: ['mother name hindi', 'mothernamehindi', 'mother hindi name'],
    negative: ['father', 'पिता'],
    inputTypes: ['text'],
  },
  {
    customerField: 'customer.spouse_name',
    synonyms: [
      'spouse name',
      "spouse's name",
      'husband name',
      'wife name',
      'पति का नाम',
      'पत्नी का नाम',
      'जीवनसाथी का नाम',
    ],
    attributes: ['spousename', 'spouse name', 'husband name', 'wife name'],
    inputTypes: ['text'],
  },
  {
    customerField: 'customer.guardian_name',
    synonyms: [
      'guardian name',
      "guardian's name",
      'name of guardian',
      'अभिभावक का नाम',
      'संरक्षक का नाम',
    ],
    attributes: ['guardianname', 'guardian name', 'gname'],
    negative: ['relation', 'संबंध'],
    inputTypes: ['text'],
  },
  {
    customerField: 'customer.guardian_relation',
    synonyms: [
      'relation with guardian',
      'relationship with guardian',
      'guardian relation',
      'अभिभावक से संबंध',
      'अभिभावक के साथ संबंध',
    ],
    attributes: ['guardianrelation', 'guardian relation', 'relationwithguardian'],
    inputTypes: ['select-one', 'radio', 'text'],
  },
  {
    customerField: 'customer.date_of_birth',
    synonyms: [
      'date of birth',
      'dob',
      'birth date',
      'date of birth as per certificate',
      'जन्म तिथि',
      'जन्म दिनांक',
      'जन्म की तारीख',
      'जन्मतिथि',
    ],
    attributes: ['dob', 'dateofbirth', 'birthdate', 'date birth'],
    negative: ['issue', 'expiry', 'valid', 'admission', 'joining', 'marriage'],
    inputTypes: ['date', 'text'],
    transform: 'date.ddmmyyyy',
  },
  {
    // Derived from date of birth at read time (apps/web/lib/customers/values.ts).
    customerField: 'customer.age',
    synonyms: ['age', 'age in years', 'आयु', 'उम्र', 'आयु वर्ष में', 'उम्र वर्ष में'],
    attributes: ['age', 'ageyears'],
    // "Age as on 01-08-2026" is counted to a cut-off date, not today; a limit is not an age.
    negative: [
      'as on',
      'as of',
      'limit',
      'relaxation',
      'proof',
      'सीमा',
      'छूट',
      'तक',
      'को आयु',
      'प्रमाण',
      'group',
    ],
    inputTypes: ['text', 'number'],
  },
  {
    customerField: 'customer.gender',
    synonyms: ['gender', 'sex', 'लिंग'],
    attributes: ['gender', 'sex'],
    inputTypes: ['select-one', 'radio', 'text'],
    transform: 'gender.full',
  },
  {
    customerField: 'customer.marital_status',
    synonyms: ['marital status', 'married status', 'वैवाहिक स्थिति'],
    attributes: ['maritalstatus', 'marital status'],
    inputTypes: ['select-one', 'radio'],
  },
  {
    customerField: 'customer.category',
    synonyms: [
      'category',
      'caste category',
      'social category',
      'reservation category',
      'श्रेणी',
      'जाति श्रेणी',
      'वर्ग',
      // Bihar recruitment and scholarship forms say कोटि for the reservation category.
      'कोटि',
      'आरक्षण कोटि',
      'आरक्षण श्रेणी',
      'आरक्षण वर्ग',
    ],
    attributes: ['category', 'castecategory', 'socialcategory'],
    negative: [
      'sub category',
      'document category',
      'exam category',
      'post category',
      'पद की',
      'पद श्रेणी',
      'certificate no',
      'certificate number',
      'प्रमाण पत्र संख्या',
      'आयु वर्ग',
      'age group',
    ],
    inputTypes: ['select-one', 'radio'],
    transform: 'category.code',
  },
  {
    customerField: 'customer.religion',
    synonyms: ['religion', 'धर्म'],
    attributes: ['religion'],
    inputTypes: ['select-one', 'text'],
  },
  {
    customerField: 'customer.nationality',
    synonyms: ['nationality', 'राष्ट्रीयता'],
    attributes: ['nationality'],
    inputTypes: ['select-one', 'text'],
  },

  // --- contact -------------------------------------------------------------
  {
    customerField: 'customer.mobile',
    synonyms: [
      'mobile number',
      'mobile no',
      'mobile',
      'contact number',
      'phone number',
      'phone no',
      'cell number',
      'मोबाइल नंबर',
      'मोबाइल',
      'संपर्क नंबर',
      'मोबाइल संख्या',
      'मो नं',
      'दूरभाष संख्या',
      'फोन नंबर',
      'संपर्क सूत्र',
    ],
    attributes: ['mobile', 'mobileno', 'mobilenumber', 'phone', 'phoneno', 'contactno'],
    negative: [
      'alternate',
      'alternative',
      'other',
      'landline',
      'std',
      'office',
      'parent',
      'guardian',
    ],
    inputTypes: ['tel', 'text', 'number'],
    transform: 'mobile.10digit',
  },
  {
    customerField: 'customer.mobile_alt',
    synonyms: [
      'alternate mobile',
      'alternate mobile number',
      'alternative mobile',
      'alternate contact number',
      'other mobile number',
      'वैकल्पिक मोबाइल',
    ],
    attributes: ['altmobile', 'alternatemobile', 'mobile2', 'altphone'],
    inputTypes: ['tel', 'text', 'number'],
    transform: 'mobile.10digit',
  },
  {
    customerField: 'customer.email',
    synonyms: [
      'email',
      'email id',
      'e mail',
      'email address',
      'ईमेल',
      'ईमेल आईडी',
      'ई मेल',
      'ईमेल पता',
    ],
    attributes: ['email', 'emailid', 'emailaddress', 'mail'],
    negative: ['confirm', 'retype', 're enter', 'parent', 'guardian', 'office'],
    inputTypes: ['email', 'text'],
  },

  // --- address (current) ---------------------------------------------------
  {
    customerField: 'customer.address.house_number',
    synonyms: [
      'house number',
      'house no',
      'building number',
      'flat number',
      'plot no',
      'door no',
      'मकान संख्या',
      'मकान नंबर',
      'मकान नं',
      'घर संख्या',
    ],
    attributes: ['houseno', 'housenumber', 'flatno', 'buildingno'],
    inputTypes: ['text'],
  },
  {
    customerField: 'customer.address.street',
    synonyms: [
      'street',
      'locality',
      'street locality',
      'road',
      'colony',
      'mohalla',
      'गली',
      'मोहल्ला',
      // Bihar: a टोला is the hamlet inside a village — the locality line of a rural address.
      'टोला',
      'tola',
      'सड़क',
    ],
    attributes: ['street', 'locality', 'colony', 'mohalla', 'tola'],
    inputTypes: ['text'],
  },
  {
    customerField: 'customer.address.village_town_city',
    synonyms: [
      'village',
      'town',
      'city',
      'village town city',
      'village or town',
      'city village',
      'गाँव',
      'गांव',
      'शहर',
      'कस्बा',
      'village name',
      'name of village',
      'ग्राम का नाम',
      /*
       * RTPS Bihar labels one field "ग्राम (Village) / मोहल्ला (Town)". The compound only —
       * bare "ग्राम" is a substring of "ग्राम पंचायत", and since a `<select>`'s nearby text
       * includes its own option labels, a lone "ग्राम" claimed the local-body-type dropdown
       * off the back of a "ग्राम पंचायत" option.
       */
      'ग्राम मोहल्ला',
    ],
    attributes: ['village', 'town', 'city', 'villagetown'],
    negative: [
      'birth',
      'exam',
      'centre',
      'center',
      'permanent',
      'panchayat',
      'पंचायत',
      'local body',
      'निकाय',
    ],
    inputTypes: ['text', 'select-one'],
  },
  {
    customerField: 'customer.address.post_office',
    synonyms: ['post office', 'post', 'po', 'डाकघर', 'डाक घर', 'पोस्ट ऑफिस', 'पोस्ट ऑफ़िस'],
    attributes: ['postoffice', 'post office', 'po'],
    inputTypes: ['text'],
  },
  {
    customerField: 'customer.address.panchayat',
    synonyms: ['panchayat', 'gram panchayat', 'पंचायत', 'ग्राम पंचायत'],
    attributes: ['panchayat', 'grampanchayat'],
    inputTypes: ['text', 'select-one'],
  },
  {
    customerField: 'customer.address.block',
    synonyms: [
      'block',
      'tehsil',
      'taluka',
      'taluk',
      'mandal',
      'ब्लॉक',
      'तहसील',
      // Bihar's revenue unit. RTPS uses it, not "block", in the Hindi label.
      'प्रखंड',
      // The same word as government letters spell it.
      'प्रखण्ड',
    ],
    attributes: ['block', 'tehsil', 'taluka', 'mandal', 'prakhand'],
    negative: ['permanent'],
    inputTypes: ['text', 'select-one'],
  },
  {
    customerField: 'customer.address.police_station',
    synonyms: ['police station', 'ps', 'थाना', 'thana', 'थाना क्षेत्र'],
    attributes: ['policestation', 'police station', 'thana'],
    inputTypes: ['text', 'select-one'],
  },
  {
    customerField: 'customer.address.ward',
    synonyms: ['ward', 'ward number', 'वार्ड', 'वार्ड संख्या', 'वार्ड नं'],
    attributes: ['ward', 'wardno'],
    negative: ['local body', 'स्थानीय निकाय'],
    inputTypes: ['text', 'select-one'],
  },
  {
    customerField: 'customer.address.district',
    synonyms: ['district', 'zila', 'जिला', 'ज़िला', 'जिले', 'जनपद'],
    attributes: ['district', 'dist', 'zila'],
    negative: [
      'permanent',
      'birth',
      'exam',
      'sub division',
      'subdivision',
      'sub divisional',
      'अनुमंडल',
    ],
    inputTypes: ['select-one', 'text'],
  },
  {
    customerField: 'customer.address.sub_division',
    synonyms: [
      'sub division',
      'subdivision',
      'sub-division',
      'sub divisional',
      'अनुमंडल',
      'उपखंड',
      'उप-खंड',
      'उप मंडल',
    ],
    attributes: ['subdivision', 'sub division', 'anumandal'],
    negative: ['permanent'],
    inputTypes: ['select-one', 'text'],
  },
  {
    customerField: 'customer.address.state',
    synonyms: ['state', 'state ut', 'राज्य'],
    attributes: ['state', 'stateid'],
    negative: ['permanent', 'birth', 'exam', 'statement', 'status', 'local body', 'स्थानीय निकाय'],
    inputTypes: ['select-one', 'text'],
  },
  {
    customerField: 'customer.address.pincode',
    synonyms: ['pin code', 'pincode', 'postal code', 'zip code', 'पिन कोड', 'पिनकोड'],
    attributes: ['pincode', 'pin', 'postalcode', 'zip'],
    negative: ['permanent'],
    inputTypes: ['text', 'number', 'tel'],
    transform: 'pin.6digit',
  },
  {
    customerField: 'customer.address.printed',
    synonyms: [
      'address',
      'full address',
      'complete address',
      'correspondence address',
      'present address',
      'current address',
      'communication address',
      'पता',
      'पूरा पता',
      'वर्तमान पता',
      'पत्राचार का पता',
    ],
    attributes: ['address', 'addressline', 'fulladdress'],
    negative: ['permanent', 'email', 'ip'],
    inputTypes: ['textarea', 'text'],
    ownTextOnly: true,
  },

  // --- address (permanent) -------------------------------------------------
  {
    customerField: 'customer.permanent_address.district',
    synonyms: ['permanent district', 'district permanent', 'स्थायी जिला', 'स्थाई जिला'],
    attributes: ['permanentdistrict', 'perm district'],
    inputTypes: ['select-one', 'text'],
  },
  {
    customerField: 'customer.permanent_address.state',
    synonyms: ['permanent state', 'state permanent', 'स्थायी राज्य', 'स्थाई राज्य'],
    attributes: ['permanentstate', 'perm state'],
    inputTypes: ['select-one', 'text'],
  },
  {
    customerField: 'customer.permanent_address.sub_division',
    synonyms: ['permanent sub division', 'sub division permanent', 'स्थायी अनुमंडल'],
    attributes: ['permanentsubdivision', 'perm sub division'],
    inputTypes: ['select-one', 'text'],
  },
  {
    customerField: 'customer.permanent_address.pincode',
    synonyms: ['permanent pin code', 'permanent pincode', 'स्थायी पिन कोड', 'स्थाई पिन कोड'],
    attributes: ['permanentpincode', 'perm pincode'],
    inputTypes: ['text', 'number', 'tel'],
    transform: 'pin.6digit',
  },
  {
    customerField: 'customer.permanent_address.printed',
    synonyms: ['permanent address', 'स्थायी पता', 'स्थाई पता'],
    attributes: ['permanentaddress', 'permaddress'],
    inputTypes: ['textarea', 'text'],
    // "Permanent Address" is also a section heading, with a whole block of fields under it.
    ownTextOnly: true,
  },

  // --- identity ------------------------------------------------------------
  {
    customerField: 'customer.aadhaar',
    synonyms: [
      'aadhaar',
      'aadhaar number',
      'aadhaar no',
      'aadhaar card',
      'aadhaar card number',
      'aadhar',
      'aadhar number',
      'aadhar no',
      'aadhar card',
      'uid',
      'uidai',
      'आधार',
      'आधार संख्या',
      'आधार नंबर',
      'आधार कार्ड',
    ],
    attributes: ['aadhaar', 'aadhaarno', 'aadhaarnumber', 'aadhar', 'aadharno', 'uid'],
    negative: [
      'last 4',
      'last four',
      'upload',
      'file',
      // "Aadhaar-linked mobile number", "Aadhaar seeded bank account" name a different box.
      'linked',
      'seeded',
      'mobile',
      'से जुड़ा',
      'से लिंक',
      'मोबाइल',
      'enrolment',
      'enrollment',
      'नामांकन',
    ],
    inputTypes: ['text', 'number', 'tel'],
    transform: 'number.plain',
  },
  {
    customerField: 'customer.aadhaar_last4',
    synonyms: [
      'last 4 digits of aadhaar',
      'aadhaar last four',
      'last four digits of aadhar',
      'आधार के अंतिम 4 अंक',
    ],
    attributes: ['aadhaarlast4', 'aadharlast4'],
    inputTypes: ['text', 'number'],
  },
  {
    customerField: 'customer.pan',
    synonyms: ['pan', 'pan number', 'pan card number', 'permanent account number', 'पैन नंबर'],
    attributes: ['pan', 'panno', 'pannumber', 'pancard'],
    negative: ['panchayat', 'company', 'father', 'upload'],
    inputTypes: ['text'],
    transform: 'text.upper',
  },
  {
    customerField: 'customer.voter_id',
    synonyms: [
      'voter id',
      'epic number',
      'epic no',
      'voter id number',
      'voter card number',
      'election card',
      'वोटर आईडी',
      'मतदाता पहचान पत्र',
      'मतदाता पहचान पत्र संख्या',
    ],
    attributes: ['voterid', 'epic', 'epicno'],
    inputTypes: ['text'],
    transform: 'text.upper',
  },
  {
    customerField: 'customer.ration_card',
    synonyms: [
      'ration card',
      'ration card number',
      'ration card no',
      'rc number',
      'राशन कार्ड',
      'राशन कार्ड संख्या',
      'राशन कार्ड नंबर',
    ],
    attributes: ['rationcard', 'rationcardno', 'rationcardnumber', 'ration card', 'rcno'],
    // The head-of-family and member boxes on a ration-card form are not the card number.
    negative: ['upload', 'file', 'type', 'प्रकार', 'holder', 'मुखिया', 'member', 'सदस्य'],
    inputTypes: ['text', 'number'],
    transform: 'text.upper',
  },
  {
    customerField: 'customer.driving_licence',
    synonyms: [
      'driving licence number',
      'driving license number',
      'driving licence no',
      'driving license no',
      'dl number',
      'dl no',
      'ड्राइविंग लाइसेंस',
      'ड्राइविंग लाइसेंस संख्या',
    ],
    attributes: ['dlno', 'dlnumber', 'drivinglicence', 'drivinglicense', 'licenceno', 'licenseno'],
    negative: ['upload', 'file', 'issue', 'expiry', 'valid', 'जारी', 'learner'],
    inputTypes: ['text'],
    transform: 'text.upper',
  },
  {
    customerField: 'customer.passport',
    synonyms: ['passport number', 'passport no', 'पासपोर्ट संख्या', 'पासपोर्ट नंबर'],
    attributes: ['passportno', 'passportnumber'],
    // "Passport size photo" is the most common use of the word on an Indian form.
    negative: ['size', 'photo', 'फोटो', 'upload', 'file', 'issue', 'expiry', 'valid', 'जारी'],
    inputTypes: ['text'],
    transform: 'text.upper',
  },
  {
    customerField: 'customer.bpl_card_number',
    synonyms: [
      'bpl card number',
      'bpl card no',
      'bpl no',
      'bpl number',
      'below poverty line card number',
      'बीपीएल कार्ड नंबर',
      'बीपीएल संख्या',
    ],
    attributes: ['bplcardno', 'bplno', 'bplcard', 'bplnumber'],
    inputTypes: ['text', 'number'],
  },

  // --- education -----------------------------------------------------------
  {
    customerField: 'customer.education.class10.board',
    synonyms: [
      '10th board',
      'matric board',
      'board name 10th',
      'secondary board',
      'दसवीं बोर्ड',
      'मैट्रिक बोर्ड',
    ],
    attributes: ['board10', 'tenthboard', 'matricboard'],
    inputTypes: ['text', 'select-one'],
  },
  {
    customerField: 'customer.education.class10.roll_number',
    synonyms: [
      '10th roll number',
      'matric roll no',
      'matric roll number',
      'secondary roll number',
      'दसवीं रोल नंबर',
      'मैट्रिक रोल नंबर',
    ],
    attributes: ['roll10', 'tenthroll', 'matricroll'],
    // Bihar Board prints a Roll Code (the school's code) and a Roll Number; portals ask both.
    negative: ['roll code', 'रोल कोड', 'rollcode'],
    inputTypes: ['text'],
  },
  {
    customerField: 'customer.education.class10.passing_year',
    synonyms: [
      '10th passing year',
      'year of passing 10th',
      'matric passing year',
      'दसवीं उत्तीर्ण वर्ष',
      'मैट्रिक उत्तीर्ण वर्ष',
    ],
    attributes: ['year10', 'tenthyear', 'matricyear'],
    inputTypes: ['text', 'number', 'select-one'],
  },
  {
    customerField: 'customer.education.class12.board',
    synonyms: [
      '12th board',
      'intermediate board',
      'senior secondary board',
      'बारहवीं बोर्ड',
      'इंटर बोर्ड',
      'इंटरमीडिएट बोर्ड',
    ],
    attributes: ['board12', 'twelfthboard', 'interboard'],
    inputTypes: ['text', 'select-one'],
  },
  {
    customerField: 'customer.education.class12.roll_number',
    synonyms: [
      '12th roll number',
      'intermediate roll no',
      'intermediate roll number',
      'inter roll number',
      'बारहवीं रोल नंबर',
      'इंटर रोल नंबर',
    ],
    attributes: ['roll12', 'twelfthroll', 'interroll'],
    negative: ['roll code', 'रोल कोड', 'rollcode'],
    inputTypes: ['text'],
  },
  {
    customerField: 'customer.education.class12.passing_year',
    synonyms: [
      '12th passing year',
      'year of passing 12th',
      'inter passing year',
      'बारहवीं उत्तीर्ण वर्ष',
      'इंटर उत्तीर्ण वर्ष',
    ],
    attributes: ['year12', 'twelfthyear', 'interyear'],
    inputTypes: ['text', 'number', 'select-one'],
  },

  // --- certificates --------------------------------------------------------
  {
    customerField: 'customer.certificate.caste.number',
    synonyms: ['caste certificate number', 'caste certificate no', 'जाति प्रमाण पत्र संख्या'],
    attributes: ['castecertno', 'castecertificateno'],
    inputTypes: ['text'],
  },
  {
    customerField: 'customer.certificate.caste.sub_caste',
    synonyms: ['sub caste', 'subcaste', 'sub-caste', 'उप जाति', 'उपजाति', 'उप-जाति'],
    attributes: ['subcaste', 'sub caste'],
    inputTypes: ['text'],
  },
  {
    customerField: 'customer.certificate.income.number',
    synonyms: ['income certificate number', 'income certificate no', 'आय प्रमाण पत्र संख्या'],
    attributes: ['incomecertno', 'incomecertificateno'],
    inputTypes: ['text'],
  },
  {
    customerField: 'customer.certificate.residence.number',
    synonyms: [
      'residence certificate number',
      'domicile certificate number',
      'निवास प्रमाण पत्र संख्या',
    ],
    attributes: ['residencecertno', 'domicilecertno'],
    inputTypes: ['text'],
  },
  {
    customerField: 'customer.annual_income',
    synonyms: [
      'annual income',
      'family income',
      'yearly income',
      'total income',
      'वार्षिक आय',
      'पारिवारिक आय',
      // RTPS Bihar's income certificate form labels this "कुल आय (वार्षिक)".
      'कुल आय',
      'सालाना आय',
      'वार्षिक पारिवारिक आय',
    ],
    attributes: ['annualincome', 'familyincome', 'totalincome', 'income'],
    // A monthly figure filled with the annual one is a wrong statement on a government form.
    negative: [
      'certificate no',
      'certificate number',
      'source',
      'स्रोत',
      'monthly',
      'per month',
      'मासिक',
      'प्रति माह',
    ],
    inputTypes: ['text', 'number'],
    // Portals reject "1,20,000"; the profile stores it however the operator typed it.
    transform: 'number.plain',
  },

  // --- banking -------------------------------------------------------------
  {
    customerField: 'customer.bank.name',
    synonyms: ['bank name', 'name of bank', 'बैंक का नाम'],
    attributes: ['bankname', 'bank'],
    inputTypes: ['text', 'select-one'],
  },
  {
    customerField: 'customer.bank.account_number',
    synonyms: [
      'account number',
      'bank account number',
      'account no',
      'खाता संख्या',
      'खाता नंबर',
      'खाता सं',
    ],
    attributes: ['accountno', 'accountnumber', 'bankaccount', 'acno'],
    negative: ['card', 'confirm', 'retype', 're enter'],
    inputTypes: ['text', 'number'],
  },
  {
    customerField: 'customer.bank.account_holder_name',
    synonyms: [
      'account holder name',
      'name of account holder',
      'account holder',
      'name as per bank',
      'name as in bank account',
      'खाताधारी का नाम',
      'खाता धारक का नाम',
    ],
    attributes: ['accountholdername', 'accholdername', 'account holder name'],
    inputTypes: ['text'],
  },
  {
    customerField: 'customer.bank.ifsc',
    synonyms: ['ifsc', 'ifsc code', 'आईएफएससी', 'आईएफएससी कोड', 'ifs code'],
    attributes: ['ifsc', 'ifsccode'],
    inputTypes: ['text'],
    transform: 'text.upper',
  },
  {
    customerField: 'customer.bank.branch',
    synonyms: ['branch name', 'bank branch', 'शाखा', 'शाखा का नाम'],
    attributes: ['branchname', 'branch'],
    inputTypes: ['text'],
  },
];

/** Words that put an address box in the permanent block, in English and both Hindi spellings. */
export const PERMANENT_ADDRESS_WORDS = ['permanent', 'स्थायी', 'स्थाई'] as const;

/** Words that put an address box in the present (correspondence) block. */
export const PRESENT_ADDRESS_WORDS = [
  'present',
  'current',
  'correspondence',
  'communication',
  'वर्तमान',
  'पत्राचार',
] as const;

const CURRENT_ADDRESS = 'customer.address.';
const PERMANENT_ADDRESS = 'customer.permanent_address.';

const DEVANAGARI = /[\u0900-\u097F]/;

/**
 * The permanent-address half of the dictionary, derived from the current-address entries.
 *
 * Bihar forms (scholarship, pension, police and BSSC recruitment) carry a present and a
 * permanent block with the same parts in each: village, post office, panchayat, block, police
 * station, ward. Hand-writing a twin for every part let them drift; instead each current entry
 * that has no hand-written permanent twin gets one here, with "permanent" / "स्थायी" / "स्थाई"
 * in front of its synonyms, and every current entry learns to reject those words.
 *
 * A box that only says "District" under a "Permanent Address" heading is placed by the mapper
 * (`placeAddressByHeading`), not here: a heading is shared by every box under it, so it is
 * never treated as the box's own naming.
 *
 * Derived entries go in just before the first hand-written permanent entry, so on a tie with
 * the permanent printed-address blob ("Permanent Address Village") the specific part wins, the
 * same order the current block already relies on.
 */
function withPermanentAddress(entries: readonly DictionaryEntry[]): DictionaryEntry[] {
  const handWritten = new Set(
    entries.map((entry) => entry.customerField).filter((key) => key.startsWith(PERMANENT_ADDRESS)),
  );
  const permanentWords: readonly string[] = PERMANENT_ADDRESS_WORDS;

  const derived: DictionaryEntry[] = [];
  for (const entry of entries) {
    if (!entry.customerField.startsWith(CURRENT_ADDRESS)) continue;
    const customerField = PERMANENT_ADDRESS + entry.customerField.slice(CURRENT_ADDRESS.length);
    if (handWritten.has(customerField)) continue;
    const negative = (entry.negative ?? []).filter((word) => !permanentWords.includes(word));
    derived.push({
      customerField,
      synonyms: entry.synonyms.flatMap((synonym) =>
        DEVANAGARI.test(synonym)
          ? [`स्थायी ${synonym}`, `स्थाई ${synonym}`]
          : [`permanent ${synonym}`],
      ),
      attributes: (entry.attributes ?? []).flatMap((attribute) => [
        `permanent ${attribute}`,
        `perm ${attribute}`,
      ]),
      ...(negative.length > 0 ? { negative } : {}),
      ...(entry.inputTypes ? { inputTypes: entry.inputTypes } : {}),
      ...(entry.transform ? { transform: entry.transform } : {}),
      ownTextOnly: true,
    });
  }

  const result: DictionaryEntry[] = [];
  let inserted = false;
  for (const entry of entries) {
    if (!inserted && entry.customerField.startsWith(PERMANENT_ADDRESS)) {
      result.push(...derived);
      inserted = true;
    }
    result.push(
      entry.customerField.startsWith(CURRENT_ADDRESS)
        ? {
            ...entry,
            negative: [...new Set([...(entry.negative ?? []), ...permanentWords])],
          }
        : entry,
    );
  }
  if (!inserted) result.push(...derived);
  return result;
}

export const MAPPING_DICTIONARY: readonly DictionaryEntry[] = withPermanentAddress(BASE_DICTIONARY);

/**
 * The permanent-address twin of a current-address field, or `null` when there is none.
 * Used by the mapper to place a box by its section heading.
 */
export function permanentAddressTwin(customerField: string): string | null {
  if (!customerField.startsWith(CURRENT_ADDRESS)) return null;
  return PERMANENT_ADDRESS + customerField.slice(CURRENT_ADDRESS.length);
}

export const DICTIONARY_BY_FIELD: ReadonlyMap<string, DictionaryEntry> = new Map(
  MAPPING_DICTIONARY.map((entry) => [entry.customerField, entry]),
);

/**
 * Normalises a label or attribute for comparison.
 *
 * Devanagari is preserved untouched — lowercasing and punctuation stripping are Latin-script
 * operations, and Hindi labels must survive them intact.
 */
export function normalizeLabel(input: string | null | undefined): string {
  if (!input) return '';
  return input
    .replace(/([a-z0-9])([A-Z])/g, '$1 $2')
    .toLowerCase()
    .replace(/[_\-./\\]+/g, ' ')
    .replace(/[*:?()[\]{}"”“]/g, ' ')
    .replace(/['’`]/g, '')
    .replace(/\s+/g, ' ')
    .trim();
}
