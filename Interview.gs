const INTERVIEW_SHEET_NAME_ = 'Interview_Assessments';
const INTERVIEW_HEADERS_ = [
  'ID',
  'Created_At',
  'Updated_At',
  'Employee_ID',
  'Candidate_Name',
  'Candidate_Email',
  'Role_Applied',
  'Token_Hash',
  'Meet_Link',
  'Calendar_Link',
  'Doc_URL',
  'Interview_At',
  'Duration_Minutes',
  'Question_IDs_JSON',
  'Generated_Questions_JSON',
  'Option_Order_JSON',
  'Answers_JSON',
  'Experience_Level',
  'Pass_Cutoff',
  'Verdict',
  'Score',
  'Max_Score',
  'Percentage',
  'Tab_Switches',
  'Status',
  'Expires_At',
  'Started_At',
  'Submitted_At',
];

const INTERVIEW_QUESTION_BANK_ = {
  SALES: [
    {
      id: 'SLS-1',
      prompt: 'A B2B buyer asks for 400 cotton roti covers at Rs 95 each (list price Rs 110). MOQ is 500 for Rs 95 and 250 for Rs 102. What is the single BEST immediate quote decision without breaking policy?',
      options: [
        'Offer Rs 102 for 400 pcs and mention Rs 95 unlocks at 500 pcs',
        'Immediately approve Rs 95 for 400 pcs without manager approval',
        'Refuse the inquiry completely because quantity is below 500',
        'Quote Rs 110 only and do not share the MOQ slab',
      ],
      answer: 0,
    },
    {
      id: 'SLS-2',
      prompt: 'A buyer pays 30% advance on a Rs 1,00,000 order (excluding 5% GST) and asks to dispatch all stock today with zero credit approval. Correct ERP step?',
      options: [
        'Mark invoice as PAID and dispatch immediately',
        'Hold dispatch until balance is received or credit is approved by Admin/Accounts',
        'Reduce order quantity in the ERP to match Rs 30,000 silently',
        'Delete the old order and create a cash memo with no GST',
      ],
      answer: 1,
    },
    {
      id: 'SLS-3',
      prompt: 'Lead A has Status = NEXT_FOLLOWUP set for today 3:00 PM. You call and they ask for a quotation next Tuesday at 11:00 AM. What must you update first?',
      options: [
        'Convert Lead to Customer immediately even though no order is confirmed',
        'Set Status = NEXT_FOLLOWUP, update Next_Followup_At to Tuesday 11:00 AM, and log short call notes',
        'Mark Lead as WON so your target count goes up',
        'Leave Next_Followup_At blank and remember it on paper',
      ],
      answer: 1,
    },
    {
      id: 'SLS-4',
      prompt: 'Which marketplace order type should a B2B Sales Executive follow up on if assigned ONLY B2B Website and IndiaMART?',
      options: [
        'Amazon FBA and Flipkart retail returns',
        'Only B2B Website orders and IndiaMART B2B leads/orders',
        'All D2C Shopify COD orders',
        'Employee attendance and payroll entries',
      ],
      answer: 1,
    },
    {
      id: 'SLS-5',
      prompt: 'A converted customer already exists in Customers with the same phone/email as a new Lead. Best action?',
      options: [
        'Create a second duplicate Customer row with a slightly different spelling',
        'Link/update the existing Customer record so follow-up and order history stay in one place',
        'Delete the older Customer record and lose their past invoices',
        'Ignore the repeat buyer inquiry',
      ],
      answer: 1,
    },
    {
      id: 'SLS-6',
      prompt: 'A wholesale quote is Rs 250/set before 5% GST. A buyer says: "Give me final price INCLUDING GST for 120 sets." (Ignore shipping.) Exact total?',
      options: [
        'Rs 30,000',
        'Rs 31,500',
        'Rs 31,200',
        'Rs 33,000',
      ],
      answer: 1,
    },
  ],
  ACCOUNTS: [
    {
      id: 'ACC-1',
      prompt: 'An intra-state taxable supply (same state: Gujarat to Gujarat) of Rs 20,000 attracts 12% GST. How is tax split on the invoice?',
      options: [
        'IGST Rs 2,400',
        'CGST Rs 1,200 + SGST Rs 1,200',
        'CGST Rs 2,400 only',
        'SGST Rs 600 + IGST Rs 1,800',
      ],
      answer: 1,
    },
    {
      id: 'ACC-2',
      prompt: 'Order total is Rs 42,000 (inclusive of 5% GST). What is the taxable value BEFORE GST?',
      options: [
        'Rs 39,900',
        'Rs 40,000',
        'Rs 40,500',
        'Rs 39,500',
      ],
      answer: 1,
    },
    {
      id: 'ACC-3',
      prompt: 'Monthly sales are Rs 5,00,000 (delivered, ex-GST), direct product cost Rs 3,10,000, shipping/fees Rs 40,000, dated expenses Rs 60,000. Net profit?',
      options: [
        'Rs 1,90,000',
        'Rs 1,50,000',
        'Rs 90,000',
        'Rs 1,10,000',
      ],
      answer: 2,
    },
    {
      id: 'ACC-4',
      prompt: 'One delivered order is missing its product cost price (`Cost_Price`). What should an accurate ERP P&L report do?',
      options: [
        'Assume cost is Rs 0 and show 100% profit on that order',
        'Flag/withhold net profit until cost data is verified so profit is not overstated',
        'Delete the delivered order from sales',
        'Copy a random competitor price',
      ],
      answer: 1,
    },
    {
      id: 'ACC-5',
      prompt: 'A supplier invoice is Rs 50,000 and you issued a Purchase Return debit note of Rs 8,000. Net payable before TDS/adjustments?',
      options: [
        'Rs 58,000',
        'Rs 42,000',
        'Rs 50,000',
        'Rs 40,000',
      ],
      answer: 1,
    },
    {
      id: 'ACC-6',
      prompt: 'Why should an Accountant never delete posted `Inventory_Transactions` or `Audit_Logs` rows directly?',
      options: [
        'Because Google Sheets charges extra per delete',
        'Because deleting breaks ledger balance integrity and financial audit traceability; corrections require reversing entries',
        'Because only Sales team can delete logs',
        'Because dates stop sorting',
      ],
      answer: 1,
    },
  ],
  PRODUCTION: [
    {
      id: 'PRD-1',
      prompt: 'A bundle has Quantity = 120 pcs. Karigar reports Completed = 105 pcs and Rejected = 12 pcs. How many pcs remain pending?',
      options: [
        '15 pcs',
        '3 pcs',
        '12 pcs',
        '0 pcs',
      ],
      answer: 1,
    },
    {
      id: 'PRD-2',
      prompt: 'QC inspects 200 stitched covers: 184 pass, 10 rework, 6 scrap. How many pcs may enter approved Finished Goods inventory immediately?',
      options: [
        '200 pcs',
        '194 pcs',
        '184 pcs',
        '190 pcs',
      ],
      answer: 2,
    },
    {
      id: 'PRD-3',
      prompt: 'A karigar completes 150 pcs. Piece rate is Rs 6.50/pc up to 100 pcs and Rs 7.50/pc for extra pcs above 100. Total earning?',
      options: [
        'Rs 975',
        'Rs 1,025',
        'Rs 1,125',
        'Rs 1,050',
      ],
      answer: 1,
    },
    {
      id: 'PRD-4',
      prompt: 'Production entry shows Start_Time = 14:30 and End_Time = 13:45 on the same day. What should happen?',
      options: [
        'Save it normally',
        'Reject the entry because End_Time must be later than Start_Time',
        'Swap the operator name',
        'Double the quantity automatically',
      ],
      answer: 1,
    },
    {
      id: 'PRD-5',
      prompt: 'A stitching machine develops thread-break downtime of 45 minutes. Correct ERP record?',
      options: [
        'Do nothing if shift target is missed',
        'Log Machine_Maintenance / breakdown record with downtime minutes and issue notes',
        'Mark all pending bundles as QC passed',
        'Change the machine ID',
      ],
      answer: 1,
    },
    {
      id: 'PRD-6',
      prompt: 'Why does each Production Bundle get a unique QR code (`MLX-BUNDLE:...`)?',
      options: [
        'To replace customer invoices',
        'To trace exact quantity, worker, machine, department, and QC status without typing duplicate IDs',
        'To store employee passwords',
        'To increase fabric weight',
      ],
      answer: 1,
    },
  ],
  STORE: [
    {
      id: 'STR-1',
      prompt: 'Finished Goods stock shows On-Hand = 80 pcs and Reserved = 55 pcs. A rush order asks for 30 pcs. Can you confirm immediate dispatch?',
      options: [
        'Yes, because 80 > 30',
        'No, only 25 pcs are available (80 - 55 reserved); 5 pcs are short',
        'Yes, cancel reserved stock without asking Sales',
        'Yes, enter negative stock of -5',
      ],
      answer: 1,
    },
    {
      id: 'STR-2',
      prompt: 'Supplier delivers 500 meters of fabric, PO was 500 meters, but 20 meters are torn/damaged on arrival. Correct GRN receipt?',
      options: [
        'Receive 500 m as good stock',
        'Receive only good accepted stock (480 m) and log 20 m rejection/purchase return against PO',
        'Skip GRN completely',
        'Add 520 m to be safe',
      ],
      answer: 1,
    },
    {
      id: 'STR-3',
      prompt: 'Why does an inventory movement require an `Idempotency_Key`?',
      options: [
        'To print a bigger barcode',
        'To stop accidental double-click/network retry from deducting or adding stock twice',
        'To encrypt the supplier email',
        'To bypass admin approval',
      ],
      answer: 1,
    },
    {
      id: 'STR-4',
      prompt: 'Stock is moved from `RAW_PRODUCTION` to `FINISHED_GOODS`. Which pair of ledger entries keeps total stock accurate?',
      options: [
        'TRANSFER_OUT at source and TRANSFER_IN at destination linked to the same Stock_Transfer ID',
        'Two RECEIPT entries',
        'One ADJUSTMENT_IN only',
        'Edit `Products.Stock_Qty` directly in the sheet',
      ],
      answer: 0,
    },
    {
      id: 'STR-5',
      prompt: 'Minimum reorder level is 120 pcs. Current available stock is 45 pcs and daily usage is 15 pcs. Days of stock left?',
      options: [
        '8 days',
        '3 days',
        '5 days',
        '2 days',
      ],
      answer: 1,
    },
    {
      id: 'STR-6',
      prompt: 'A customer return arrives with torn packaging and oil stains. Can it be added directly to resellable stock?',
      options: [
        'Yes, always add returns to available stock',
        'No, only QC-inspected RESELLABLE returns can enter available stock via RETURN_RESALE',
        'Yes, ship it to the next Amazon order',
        'Delete the return record',
      ],
      answer: 1,
    },
  ],
  ECOMMERCE: [
    {
      id: 'ECM-1',
      prompt: 'Shopify order #1042 sells for Rs 599, shipping fee Rs 60, marketplace/gateway fee Rs 25, product cost Rs 290 (ignore GST). Gross order margin?',
      options: [
        'Rs 309',
        'Rs 224',
        'Rs 249',
        'Rs 284',
      ],
      answer: 1,
    },
    {
      id: 'ECM-2',
      prompt: 'An order is cancelled on Shopify before dispatch. What MUST happen to inventory?',
      options: [
        'Keep stock permanently deducted',
        'Release the reserved stock so SKU count stays accurate and prevent overselling',
        'Duplicate the order as a return',
        'Lower the product MRP',
      ],
      answer: 1,
    },
    {
      id: 'ECM-3',
      prompt: 'Why is SKU mapping critical across Amazon, Flipkart, Meesho, and Shopify?',
      options: [
        'So every platform uses a different product photo',
        'So orders and stock sync to the exact same master ERP product without mismatching variants',
        'So customers cannot read the price',
        'So GST becomes 0%',
      ],
      answer: 1,
    },
    {
      id: 'ECM-4',
      prompt: 'Your marketplace listing uses a 1500x1500 product photo. Best display rule on ERP product cards?',
      options: [
        'Crop top and bottom aggressively to fit a short bar',
        'Use 1:1 square container with `object-fit: contain` so the full product & text remain visible',
        'Stretch horizontally until it fills width',
        'Hide images completely',
      ],
      answer: 1,
    },
    {
      id: 'ECM-5',
      prompt: 'Syncing Shopify orders into ERP runs twice in 1 minute. Correct system behavior?',
      options: [
        'Import every order twice for backup',
        'Skip already-imported external Order IDs to prevent duplicate orders',
        'Overwrite all ERP orders with blanks',
        'Stop syncing permanently',
      ],
      answer: 1,
    },
    {
      id: 'ECM-6',
      prompt: 'What is the main operational difference between RTO (Return to Origin) and a customer return?',
      options: [
        'RTO is undelivered shipment returning from courier before customer accepts; customer return happens after delivery',
        'They are completely identical in every report',
        'RTO happens only on wholesale cash invoices',
        'Customer return has zero courier cost ever',
      ],
      answer: 0,
    },
  ],
  BACK_OFFICE: [
    {
      id: 'BOF-1',
      prompt: 'You receive a new product in ERP and leave the SKU field blank. What should the ERP do?',
      options: [
        'Crash the browser',
        'Auto-generate a unique ERP SKU for the new product',
        'Use the employee email as SKU',
        'Set SKU to "123" for every product',
      ],
      answer: 1,
    },
    {
      id: 'BOF-2',
      prompt: 'A supplier asks you to update a PO quantity from 100 to 150 pcs AFTER partial GRN of 40 pcs arrived. Best practice?',
      options: [
        'Delete the PO and forget the 40 pcs already received',
        'Update carefully with audit trail keeping the 40 pcs GRN linked so remaining pending = 110 pcs',
        'Enter 150 pcs again as a second GRN (total 190)',
        'Tell the store manager via verbal note only',
      ],
      answer: 1,
    },
    {
      id: 'BOF-3',
      prompt: 'An official marketplace shipping label PDF upload fails because the file is actually a `.png` renamed to `.pdf`. Why?',
      options: [
        'The filename was too short',
        'Server validates actual PDF file signature bytes, not just the file extension',
        'Internet speed is slow',
        'Printer cable is unplugged',
      ],
      answer: 1,
    },
    {
      id: 'BOF-4',
      prompt: 'A user tries to access `Audit_Logs` or `Users` module even though their role is Back Office. Expected ERP behavior?',
      options: [
        'Allow access once and warn later',
        'Block access strictly on the server based on role permissions',
        'Show fake sample rows',
        'Email the admin password',
      ],
      answer: 1,
    },
    {
      id: 'BOF-5',
      prompt: 'Which action prevents silent overwriting or saving bad production entries?',
      options: [
        'Show "Saved!" immediately before server responds',
        'Validate inputs, disable double-submit, and show success only after server confirms save',
        'Ignore server error messages',
        'Reload the page mid-save',
      ],
      answer: 1,
    },
    {
      id: 'BOF-6',
      prompt: 'A daily report says 3 QC inspections are pending and 1 raw material is low stock. First priority?',
      options: [
        'Hide the alert',
        'Escalate low-stock purchase request and assign QC check to prevent dispatch delay',
        'Delete the pending tasks',
        'Wait until month-end',
      ],
      answer: 1,
    },
  ],
  GRAPHIC_DESIGN: [
    {
      id: 'GFX-1',
      difficulty: 'EASY',
      prompt: 'Which image dimensions are BEST for Mahalaxmi Enterprise square product cards on Amazon, Flipkart, and ERP?',
      options: [
        '1500 x 1500 px (1:1 square)',
        '1920 x 400 px (ultra-wide banner)',
        '300 x 300 px (low-res thumbnail)',
        '800 x 1800 px (tall strip)',
      ],
      answer: 0,
    },
    {
      id: 'GFX-2',
      difficulty: 'EASY',
      prompt: 'Which color mode MUST be used when exporting a product catalog or label for commercial offset printing?',
      options: [
        'CMYK',
        'RGB',
        'Indexed GIF',
        'WebP Animation',
      ],
      answer: 0,
    },
    {
      id: 'GFX-3',
      difficulty: 'MEDIUM',
      prompt: 'Amazon rejects a main product image with promotional text "50% OFF" and a bright red starburst. Why?',
      options: [
        'File size was under 5 MB',
        'Main listing images require a clean white background with no promotional badges or extra text overlays',
        'PNG files are illegal on Amazon',
        'Only vertical videos are allowed',
      ],
      answer: 1,
    },
    {
      id: 'GFX-4',
      difficulty: 'MEDIUM',
      prompt: 'A 1500x1500 cotton roti cover photo looks stretched and cut off inside a short wide container. Best CSS/design fix?',
      options: [
        'Use a 1:1 square frame with object-fit: contain so full product & borders remain visible',
        'Apply blur filter until text hides',
        'Stretch the width to 300%',
        'Rotate the image 45 degrees',
      ],
      answer: 0,
    },
    {
      id: 'GFX-5',
      difficulty: 'HARD',
      prompt: 'A printable box sleeve measures 10 x 6 inches at 300 DPI. What EXACT pixel size (before bleed) must the canvas be?',
      options: [
        '1000 x 600 px',
        '3000 x 1800 px',
        '1500 x 900 px',
        '6000 x 3600 px',
      ],
      answer: 1,
    },
    {
      id: 'GFX-6',
      difficulty: 'HARD',
      prompt: 'You prepare 12 festival social banners in 2 hours. Best workflow to keep Mahalaxmi branding consistent without errors?',
      options: [
        'Draw every logo, font, and color from scratch on each file',
        'Use a locked brand master template (approved logo, hex colors, fonts, safe margins) and export versioned PNG/JPG sets',
        'Copy a random competitor template with their watermark',
        'Skip proof-reading product names and prices',
      ],
      answer: 1,
    },
  ],
  HR: [
    {
      id: 'HR-1',
      difficulty: 'EASY',
      prompt: 'A new employee joins today. Which documents/steps should HR verify during onboarding?',
      options: [
        'ID proof, bank details, emergency contact, signed offer letter, and ERP role access request',
        'Only their Instagram handle',
        'Skip all records until year-end',
        'Share the Admin password verbally',
      ],
      answer: 0,
    },
    {
      id: 'HR-2',
      difficulty: 'EASY',
      prompt: 'A candidate asks for another employee’s salary during an interview. What should HR do?',
      options: [
        'Open the payroll sheet and show everyone’s salary',
        'Politely decline because employee compensation is strictly confidential, and explain the role’s offered band',
        'Post the salary list on WhatsApp group',
        'Guess a higher number to impress them',
      ],
      answer: 1,
    },
    {
      id: 'HR-3',
      difficulty: 'MEDIUM',
      prompt: 'Two karigars disagree over piece-rate credit for a shared 120-pc bundle. Best HR action?',
      options: [
        'Pay both workers for 120 pcs each (240 total)',
        'Verify the ERP bundle scan/production log with the Supervisor and resolve neutrally based on actual recorded output',
        'Ignore both complaints permanently',
        'Deduct the full amount from both workers',
      ],
      answer: 1,
    },
    {
      id: 'HR-4',
      difficulty: 'MEDIUM',
      prompt: 'An employee resigns and leaves the company today. Most urgent security step for HR to trigger with Admin?',
      options: [
        'Leave their ERP login active for 6 months',
        'Immediately deactivate/revoke their ERP user access & collect company assets while completing full-and-final records',
        'Give their password to the next new joinee',
        'Delete all historical audit logs linked to them',
      ],
      answer: 1,
    },
    {
      id: 'HR-5',
      difficulty: 'HARD',
      prompt: 'A Sales Executive applicant scores 90% on the test but shows 6 tab switches during the 12-minute timed assessment. Best hiring decision?',
      options: [
        'Auto-hire immediately without an interview',
        'Flag as REVIEW and verify genuine skill with live screen-shared scenario questions during the Google Meet interview',
        'Delete the candidate record forever without checking',
        'Lower the pass cutoff to 10%',
      ],
      answer: 1,
    },
    {
      id: 'HR-6',
      difficulty: 'HARD',
      prompt: 'Monthly salary budget is Rs 2,50,000 for 10 staff; 1 staff takes 3 unpaid days off in a 30-day month (base salary Rs 24,000). Exact pro-rata salary?',
      options: [
        'Rs 24,000',
        'Rs 21,600',
        'Rs 22,400',
        'Rs 20,000',
      ],
      answer: 1,
    },
  ],
  CUSTOMER_SUPPORT: [
    {
      id: 'CS-1',
      difficulty: 'EASY',
      prompt: 'A customer messages angrily saying their roti cover zip arrived broken. Best FIRST response?',
      options: [
        'Blame the customer for opening the box badly',
        'Apologize sincerely, ask for a clear photo + order number, and assure quick replacement/resolution per policy',
        'Ignore the message for 4 days',
        'Ask them to buy a new piece first',
      ],
      answer: 1,
    },
    {
      id: 'CS-2',
      difficulty: 'EASY',
      prompt: 'Which customer data should NEVER be posted publicly in a reply or open WhatsApp group?',
      options: [
        'Product color options',
        'Full home address, phone number, payment IDs, or invoice PDFs',
        'Standard delivery window',
        'Company support hours',
      ],
      answer: 1,
    },
    {
      id: 'CS-3',
      difficulty: 'MEDIUM',
      prompt: 'A customer requests a refund BEFORE an order is shipped, and ERP shows status = PACKED (not yet dispatched). Right step?',
      options: [
        'Mark delivered and close the ticket',
        'Coordinate immediately with Dispatch to hold shipment, cancel cleanly, release reserved stock, then initiate refund',
        'Ship it anyway and ignore the ticket',
        'Delete the order record silently',
      ],
      answer: 1,
    },
    {
      id: 'CS-4',
      difficulty: 'MEDIUM',
      prompt: 'Your team resolves 45 out of 50 customer tickets within the 24-hour SLA. Exact SLA compliance rate?',
      options: [
        '85%',
        '90%',
        '95%',
        '80%',
      ],
      answer: 1,
    },
    {
      id: 'CS-5',
      difficulty: 'HARD',
      prompt: 'A repeat B2B buyer reports 18 missing pieces out of a 300-pc bulk carton. Best escalation workflow?',
      options: [
        'Argue without checking dispatch weight',
        'Log formal shortage claim, cross-check packing slip, carton weight & QC log, then escalate approved replacement/credit note via Admin',
        'Send 50 extra pcs unrecorded',
        'Close the ticket as resolved with no reply',
      ],
      answer: 1,
    },
    {
      id: 'CS-6',
      difficulty: 'HARD',
      prompt: 'A marketplace return arrives without tags and heavily used. Policy requires evidence before denying refund. Correct ERP action?',
      options: [
        'Approve full refund and add item to resellable stock',
        'Upload clear unboxing photos/notes to the Return record, mark NON-RESELLABLE, and file marketplace claim within deadline',
        'Throw the item away without logging',
        'Edit the original sales invoice total to Rs 0',
      ],
      answer: 1,
    },
  ],
  DISPATCH: [
    {
      id: 'DSP-1',
      difficulty: 'EASY',
      prompt: 'Before handing a parcel to the courier, which check prevents wrong-order delivery?',
      options: [
        'Verify order number, SKU/quantity inside, customer label/AWB scan, and sealed packaging',
        'Guess by box color only',
        'Skip scanning when busy',
        'Put two orders under one barcode',
      ],
      answer: 0,
    },
    {
      id: 'DSP-2',
      difficulty: 'EASY',
      prompt: 'What does AWB stand for in courier shipping?',
      options: [
        'Air Waybill (unique courier tracking number)',
        'Account Warehouse Balance',
        'Auto Weight Box',
        'Advance Work Batch',
      ],
      answer: 0,
    },
    {
      id: 'DSP-3',
      difficulty: 'MEDIUM',
      prompt: 'An order of 120 pcs is dispatched partially: 75 pcs in shipment #1. Exact remaining pending dispatch balance?',
      options: [
        '55 pcs',
        '45 pcs',
        '40 pcs',
        '35 pcs',
      ],
      answer: 1,
    },
    {
      id: 'DSP-4',
      difficulty: 'MEDIUM',
      prompt: 'Which practical step reduces courier RTO (Return to Origin) on COD orders?',
      options: [
        'Never confirm phone numbers or addresses',
        'Confirm address & delivery availability before dispatch and share live tracking link promptly',
        'Delay dispatch by 10 days',
        'Write fake pin codes on labels',
      ],
      answer: 1,
    },
    {
      id: 'DSP-5',
      difficulty: 'HARD',
      prompt: 'A carton measures 50 x 40 x 30 cm. Standard volumetric divisor is 5000. Dead weight is 8 kg. What weight will the courier BILL?',
      options: [
        '8 kg',
        '10 kg',
        '12 kg (whichever is higher between volumetric and dead weight)',
        '15 kg',
      ],
      answer: 2,
    },
    {
      id: 'DSP-6',
      difficulty: 'HARD',
      prompt: 'A courier manifest shows 28 parcels handed over, but only 26 appear scanned at pickup hub by evening. Correct immediate step?',
      options: [
        'Ignore the 2 missing parcels until customer complains',
        'Flag the 2 AWB numbers against signed pickup manifest & escalate to courier hub immediately before SLA expires',
        'Mark both orders as DELIVERED in ERP',
        'Delete the 2 dispatch records',
      ],
      answer: 1,
    },
  ],
};

const EXPERIENCE_PROFILES_ = {
  INTERN: { label: 'Intern / Fresher', durationMinutes: 10, passCutoff: 60, bankCount: 4, dynamicCount: 1, easyTarget: 2, mediumTarget: 2, hardTarget: 0 },
  JUNIOR: { label: 'Junior (1-2 yrs)', durationMinutes: 12, passCutoff: 65, bankCount: 4, dynamicCount: 2, easyTarget: 2, mediumTarget: 1, hardTarget: 1 },
  EXPERIENCED: { label: 'Experienced (3+ yrs)', durationMinutes: 15, passCutoff: 75, bankCount: 5, dynamicCount: 3, easyTarget: 1, mediumTarget: 2, hardTarget: 2 },
};

function generateShortCode_(length) {
  const alphabet = '23456789ABCDEFGHJKLMNPQRSTUVWXYZ';
  const seed = (Utilities.getUuid() || '') + ':' + Date.now() + ':' + Math.random();
  const digest = Utilities.computeDigest(Utilities.DigestAlgorithm.SHA_256, seed);
  let out = '';
  for (let i = 0; i < (length || 10); i += 1) {
    const raw = digest[i % digest.length];
    const byteVal = raw < 0 ? raw + 256 : raw;
    out += alphabet.charAt(byteVal % alphabet.length);
  }
  return out;
}

function inferQuestionDifficulty_(q, index, total) {
  if (q && (q.difficulty === 'EASY' || q.difficulty === 'MEDIUM' || q.difficulty === 'HARD')) {
    return q.difficulty;
  }
  if (index < 2) return 'EASY';
  if (index >= total - 2) return 'HARD';
  return 'MEDIUM';
}

function selectBalancedBankQuestions_(questions, levelProfile, seedText) {
  const tagged = questions.map(function (q, idx) {
    return { q: q, diff: inferQuestionDifficulty_(q, idx, questions.length) };
  });
  const easy = deterministicShuffle_(tagged.filter(function (t) { return t.diff === 'EASY'; }), seedText + ':E');
  const med = deterministicShuffle_(tagged.filter(function (t) { return t.diff === 'MEDIUM'; }), seedText + ':M');
  const hard = deterministicShuffle_(tagged.filter(function (t) { return t.diff === 'HARD'; }), seedText + ':H');

  const picked = []
    .concat(easy.slice(0, levelProfile.easyTarget || 1))
    .concat(med.slice(0, levelProfile.mediumTarget || 2))
    .concat(hard.slice(0, levelProfile.hardTarget || 1));

  const used = {};
  picked.forEach(function (t) { used[t.q.id] = true; });
  const extras = deterministicShuffle_(tagged.filter(function (t) { return !used[t.q.id]; }), seedText + ':X');
  while (picked.length < levelProfile.bankCount && extras.length) {
    picked.push(extras.shift());
  }
  return picked.slice(0, levelProfile.bankCount).map(function (t) {
    return Object.assign({}, t.q, { difficulty: t.diff });
  });
}

function randomInt_(min, max) {
  return min + Math.floor(Math.random() * (max - min + 1));
}

function buildNumericOptions_(correct, deltas, prefix, suffix) {
  const pre = prefix || '';
  const suf = suffix || '';
  const values = [correct];
  deltas.forEach(function (d) {
    const candidate = Math.round((correct + d) * 100) / 100;
    if (candidate >= 0 && values.indexOf(candidate) === -1) values.push(candidate);
  });
  let extra = 1;
  while (values.length < 4) {
    const fallback = Math.round((correct + (extra * (Math.abs(deltas[0]) || 10))) * 100) / 100;
    if (values.indexOf(fallback) === -1) values.push(fallback);
    extra += 1;
  }
  return values.slice(0, 4).map(function (v) {
    return pre + (Number.isInteger(v) ? v.toLocaleString('en-IN') : v.toFixed(2)) + suf;
  });
}

function generateDynamicQuestions_(roleKey, levelKey) {
  const count = (EXPERIENCE_PROFILES_[levelKey] && EXPERIENCE_PROFILES_[levelKey].dynamicCount) || 2;
  const uid = function (tag) {
    return 'DYN-' + tag + '-' + randomInt_(1000, 9999);
  };
  const generators = [];

  if (roleKey === 'SALES' || roleKey === 'ECOMMERCE') {
    generators.push(function () {
      const qty = randomInt_(4, 15) * 10;
      const rate = randomInt_(18, 45) * 10;
      const gst = [5, 12][randomInt_(0, 1)];
      const base = qty * rate;
      const finalAmt = Math.round(base * (1 + gst / 100));
      return {
        id: uid('GSTQ'),
        prompt: 'A buyer orders ' + qty + ' pcs at Rs ' + rate + '/pc (before ' + gst + '% GST). What is the EXACT final invoice amount INCLUDING GST?',
        options: buildNumericOptions_(finalAmt, [Math.round(base * 0.05), -Math.round(base * 0.05), -Math.round((finalAmt - base) * 0.5)], 'Rs '),
        answer: 0,
      };
    });
    generators.push(function () {
      const sp = randomInt_(45, 95) * 10;
      const cost = Math.round(sp * 0.45);
      const ship = randomInt_(4, 9) * 10;
      const fee = randomInt_(2, 6) * 10;
      const margin = sp - cost - ship - fee;
      return {
        id: uid('MRG'),
        prompt: 'Order sells for Rs ' + sp + ' (ex-GST). Product cost Rs ' + cost + ', shipping Rs ' + ship + ', platform/payment fee Rs ' + fee + '. Exact gross margin?',
        options: buildNumericOptions_(margin, [fee, ship, -ship], 'Rs '),
        answer: 0,
      };
    });
    generators.push(function () {
      const mrp = randomInt_(5, 12) * 100;
      const disc = [10, 15, 20][randomInt_(0, 2)];
      const net = Math.round(mrp * (1 - disc / 100));
      return {
        id: uid('DSC'),
        prompt: 'List price is Rs ' + mrp + '/set. You approve a ' + disc + '% wholesale discount. What is the net unit price before GST?',
        options: buildNumericOptions_(net, [disc * 2, -disc * 2, Math.round(mrp * 0.05)], 'Rs '),
        answer: 0,
      };
    });
  } else if (roleKey === 'ACCOUNTS') {
    generators.push(function () {
      const gst = [5, 12][randomInt_(0, 1)];
      const taxable = randomInt_(20, 80) * 1000;
      const total = Math.round(taxable * (1 + gst / 100));
      return {
        id: uid('REV'),
        prompt: 'Invoice total is Rs ' + total.toLocaleString('en-IN') + ' (INCLUSIVE of ' + gst + '% GST). What is the exact taxable value BEFORE GST?',
        options: buildNumericOptions_(taxable, [Math.round(total * gst / 100) - (total - taxable), -1000, 1500], 'Rs '),
        answer: 0,
      };
    });
    generators.push(function () {
      const taxable = randomInt_(15, 60) * 1000;
      const gst = [12, 18][randomInt_(0, 1)];
      const halfTax = Math.round((taxable * gst) / 200);
      return {
        id: uid('SPL'),
        prompt: 'Intra-state (same state) invoice taxable value is Rs ' + taxable.toLocaleString('en-IN') + ' at ' + gst + '% GST. Exact CGST amount ONLY?',
        options: buildNumericOptions_(halfTax, [halfTax, -Math.round(halfTax * 0.5), 500], 'Rs '),
        answer: 0,
      };
    });
    generators.push(function () {
      const sales = randomInt_(3, 8) * 100000;
      const cogs = Math.round(sales * 0.6);
      const fees = randomInt_(2, 5) * 10000;
      const exp = randomInt_(3, 7) * 10000;
      const profit = sales - cogs - fees - exp;
      return {
        id: uid('PNL'),
        prompt: 'Delivered sales (ex-GST) Rs ' + sales.toLocaleString('en-IN') + ', product cost Rs ' + cogs.toLocaleString('en-IN') + ', shipping/fees Rs ' + fees.toLocaleString('en-IN') + ', expenses Rs ' + exp.toLocaleString('en-IN') + '. Net profit?',
        options: buildNumericOptions_(profit, [fees, exp, -fees], 'Rs '),
        answer: 0,
      };
    });
  } else if (roleKey === 'PRODUCTION') {
    generators.push(function () {
      const qty = randomInt_(10, 20) * 10;
      const done = qty - randomInt_(12, 30);
      const rej = randomInt_(3, 10);
      const pending = qty - done - rej;
      return {
        id: uid('BND'),
        prompt: 'Bundle Quantity is ' + qty + ' pcs. Karigar completed ' + done + ' pcs and ' + rej + ' pcs were rejected. Exact pending pcs?',
        options: buildNumericOptions_(pending, [rej, -rej, 5], ' pcs'),
        answer: 0,
      };
    });
    generators.push(function () {
      const baseRate = [6, 7, 8][randomInt_(0, 2)];
      const bonusRate = baseRate + 1;
      const extra = randomInt_(2, 8) * 10;
      const total = (100 * baseRate) + (extra * bonusRate);
      return {
        id: uid('PR'),
        prompt: 'Karigar completes ' + (100 + extra) + ' pcs. Piece rate is Rs ' + baseRate + '/pc for first 100 pcs and Rs ' + bonusRate + '/pc above 100. Exact earning?',
        options: buildNumericOptions_(total, [100, -extra, bonusRate * 10], 'Rs '),
        answer: 0,
      };
    });
    generators.push(function () {
      const insp = randomInt_(15, 25) * 10;
      const scrap = randomInt_(4, 12);
      const rework = randomInt_(6, 14);
      const pass = insp - scrap - rework;
      return {
        id: uid('QC'),
        prompt: 'QC inspects ' + insp + ' pcs: ' + rework + ' rework, ' + scrap + ' scrap, rest passed. Exact qty allowed into Finished Goods stock NOW?',
        options: buildNumericOptions_(pass, [rework, scrap, rework + scrap], ' pcs'),
        answer: 0,
      };
    });
  } else if (roleKey === 'GRAPHIC_DESIGN') {
    generators.push(function () {
      const wIn = randomInt_(4, 12);
      const hIn = randomInt_(3, 8);
      const dpi = [150, 300][randomInt_(0, 1)];
      const wPx = wIn * dpi;
      const hPx = hIn * dpi;
      return {
        id: uid('DPI'),
        prompt: 'A printed label measures ' + wIn + ' x ' + hIn + ' inches at ' + dpi + ' DPI (no bleed). Exact pixel canvas size?',
        options: [
          wPx + ' x ' + hPx + ' px',
          (wPx * 2) + ' x ' + (hPx * 2) + ' px',
          Math.round(wPx / 2) + ' x ' + Math.round(hPx / 2) + ' px',
          (wIn * 72) + ' x ' + (hIn * 72) + ' px',
        ],
        answer: 0,
      };
    });
    generators.push(function () {
      const orig = [1500, 2000, 2400][randomInt_(0, 2)];
      const pct = [20, 40, 50][randomInt_(0, 2)];
      const resized = Math.round(orig * (1 - pct / 100));
      return {
        id: uid('RSZ'),
        prompt: 'A square master product photo is ' + orig + ' x ' + orig + ' px. You downscale it by ' + pct + '% for web thumbnail. Exact new size?',
        options: [
          resized + ' x ' + resized + ' px',
          Math.round(orig * pct / 100) + ' x ' + orig + ' px',
          (resized + 100) + ' x ' + (resized + 100) + ' px',
          Math.round(resized * 0.8) + ' x ' + Math.round(resized * 0.8) + ' px',
        ],
        answer: 0,
      };
    });
    generators.push(function () {
      const banners = randomInt_(8, 16);
      const minsEach = [10, 15, 20][randomInt_(0, 2)];
      const totalMins = banners * minsEach;
      return {
        id: uid('SLA'),
        prompt: 'You have ' + banners + ' marketplace images to export at ' + minsEach + ' min each. Exact total time needed (in minutes)?',
        options: buildNumericOptions_(totalMins, [minsEach, -minsEach, minsEach * 2], '', ' min'),
        answer: 0,
      };
    });
  } else if (roleKey === 'HR') {
    generators.push(function () {
      const salary = randomInt_(15, 36) * 1000;
      const absentDays = randomInt_(2, 5);
      const net = Math.round(salary * ((30 - absentDays) / 30));
      return {
        id: uid('SAL'),
        prompt: 'Monthly salary is Rs ' + salary.toLocaleString('en-IN') + ' (30-day basis). Employee has ' + absentDays + ' unpaid leave day(s). Exact pro-rata salary?',
        options: buildNumericOptions_(net, [Math.round(salary / 30), -Math.round(salary / 30), 1000], 'Rs '),
        answer: 0,
      };
    });
    generators.push(function () {
      const applicants = randomInt_(20, 50);
      const pct = [20, 25, 30][randomInt_(0, 2)];
      const shortlisted = Math.round(applicants * pct / 100);
      return {
        id: uid('SHRT'),
        prompt: 'Out of ' + applicants + ' applicants, ' + pct + '% cleared the online assessment test. Exact shortlisted count?',
        options: buildNumericOptions_(shortlisted, [2, -2, 4], '', ' candidates'),
        answer: 0,
      };
    });
    generators.push(function () {
      const staff = randomInt_(10, 25);
      const rate = randomInt_(4, 8) * 100;
      const total = staff * rate;
      return {
        id: uid('OT'),
        prompt: staff + ' workers each worked overtime earning Rs ' + rate + ' extra this week. Exact total weekly overtime payout?',
        options: buildNumericOptions_(total, [rate, -rate, rate * 2], 'Rs '),
        answer: 0,
      };
    });
  } else if (roleKey === 'CUSTOMER_SUPPORT') {
    generators.push(function () {
      const total = [20, 40, 50][randomInt_(0, 2)];
      const missed = randomInt_(2, 6);
      const pct = Math.round(((total - missed) / total) * 100);
      return {
        id: uid('CSAT'),
        prompt: 'Support team closed ' + (total - missed) + ' out of ' + total + ' tickets within 24-hour SLA. Exact SLA %?',
        options: buildNumericOptions_(pct, [5, -5, 10], '', '%'),
        answer: 0,
      };
    });
    generators.push(function () {
      const orderVal = randomInt_(6, 15) * 100;
      const qty = randomInt_(3, 6);
      const missing = randomInt_(1, 2);
      const refund = Math.round((orderVal / qty) * missing);
      return {
        id: uid('REF'),
        prompt: 'Order of ' + qty + ' identical sets totaled Rs ' + orderVal + '. Customer received ' + missing + ' damaged set(s). Exact pro-rata refund?',
        options: buildNumericOptions_(refund, [Math.round(orderVal / qty), 50, -50], 'Rs '),
        answer: 0,
      };
    });
    generators.push(function () {
      const shipped = randomInt_(10, 20) * 10;
      const rtoPct = [5, 10, 15][randomInt_(0, 2)];
      const rtoCount = Math.round(shipped * rtoPct / 100);
      return {
        id: uid('RTO'),
        prompt: shipped + ' COD orders were dispatched this week and ' + rtoPct + '% returned as RTO. Exact RTO parcel count?',
        options: buildNumericOptions_(rtoCount, [5, -5, 10], '', ' parcels'),
        answer: 0,
      };
    });
  } else if (roleKey === 'DISPATCH') {
    generators.push(function () {
      const l = [40, 50, 60][randomInt_(0, 2)];
      const w = [25, 40][randomInt_(0, 1)];
      const h = [20, 25, 30][randomInt_(0, 2)];
      const volWt = (l * w * h) / 5000;
      const deadWt = Math.max(2, Math.floor(volWt - randomInt_(1, 3)));
      return {
        id: uid('VOL'),
        prompt: 'Carton is ' + l + ' x ' + w + ' x ' + h + ' cm (divisor 5000). Dead weight is ' + deadWt + ' kg. Exact courier BILLABLE weight?',
        options: buildNumericOptions_(volWt, [deadWt - volWt, 2, -1], '', ' kg'),
        answer: 0,
      };
    });
    generators.push(function () {
      const ord = randomInt_(10, 20) * 10;
      const sent = randomInt_(4, 8) * 10;
      const rem = ord - sent;
      return {
        id: uid('PDSP'),
        prompt: 'Order requires ' + ord + ' pcs. Partial shipment #1 dispatched ' + sent + ' pcs. Exact remaining pending dispatch?',
        options: buildNumericOptions_(rem, [10, -10, 20], '', ' pcs'),
        answer: 0,
      };
    });
    generators.push(function () {
      const handed = randomInt_(25, 50);
      const unscan = randomInt_(2, 5);
      const ok = handed - unscan;
      return {
        id: uid('AWB'),
        prompt: 'Signed pickup manifest lists ' + handed + ' parcels, but ' + unscan + ' AWBs are missing hub scan. Exact scanned parcels?',
        options: buildNumericOptions_(ok, [unscan, -unscan, 1], '', ' parcels'),
        answer: 0,
      };
    });
  } else {
    generators.push(function () {
      const onHand = randomInt_(6, 14) * 10;
      const reserved = randomInt_(2, 5) * 10;
      const avail = onHand - reserved;
      return {
        id: uid('AVL'),
        prompt: 'Warehouse shows On-Hand = ' + onHand + ' pcs and Reserved = ' + reserved + ' pcs. Exact FREE stock available for a new order?',
        options: buildNumericOptions_(avail, [reserved, -10, 15], ' pcs'),
        answer: 0,
      };
    });
    generators.push(function () {
      const daily = randomInt_(8, 20);
      const days = randomInt_(3, 7);
      const stock = daily * days;
      return {
        id: uid('COV'),
        prompt: 'Available raw material is ' + stock + ' m and average daily usage is ' + daily + ' m/day. Exactly how many days of stock remain?',
        options: buildNumericOptions_(days, [1, 2, -1], ' days'),
        answer: 0,
      };
    });
    generators.push(function () {
      const poQty = randomInt_(20, 60) * 10;
      const grn1 = randomInt_(6, 12) * 10;
      const rem = poQty - grn1;
      return {
        id: uid('PO'),
        prompt: 'PO quantity is ' + poQty + ' pcs. First GRN received ' + grn1 + ' good pcs. Exact remaining pending PO balance?',
        options: buildNumericOptions_(rem, [grn1, 20, -20], ' pcs'),
        answer: 0,
      };
    });
  }

  return generators.slice(0, count).map(function (fn) { return fn(); });
}

function getExperienceLevel_(rawLevel) {
  const key = String(rawLevel || 'JUNIOR').trim().toUpperCase().replace(/[\s-]+/g, '_');
  if (EXPERIENCE_PROFILES_[key]) return key;
  if (key.indexOf('INTERN') !== -1 || key.indexOf('FRESH') !== -1) return 'INTERN';
  if (key.indexOf('EXP') !== -1 || key.indexOf('SENIOR') !== -1 || key.indexOf('LEAD') !== -1) return 'EXPERIENCED';
  return 'JUNIOR';
}

function findQuestionInRecord_(qId, generatedMap) {
  if (generatedMap && generatedMap[qId]) return generatedMap[qId];
  return findQuestionById_(qId);
}

function ensureInterviewSheet_() {
  const spreadsheet = getSpreadsheet_();
  let sheet = spreadsheet.getSheetByName(INTERVIEW_SHEET_NAME_);
  if (!sheet) {
    sheet = spreadsheet.insertSheet(INTERVIEW_SHEET_NAME_);
    sheet.getRange(1, 1, 1, INTERVIEW_HEADERS_.length).setValues([INTERVIEW_HEADERS_]);
    sheet.setFrozenRows(1);
    sheet.hideSheet();
  } else if (typeof ensureHeaders_ === 'function') {
    ensureHeaders_(sheet, INTERVIEW_HEADERS_);
  }
  return sheet;
}

function hashAssessmentToken_(token) {
  const digest = Utilities.computeDigest(Utilities.DigestAlgorithm.SHA_256, String(token || ''));
  return digest.map(function (b) {
    const v = b < 0 ? b + 256 : b;
    return (v < 16 ? '0' : '') + v.toString(16);
  }).join('');
}

function deterministicShuffle_(items, seedText) {
  const list = items.slice();
  let seed = 0;
  const s = String(seedText || 'seed');
  for (let i = 0; i < s.length; i += 1) {
    seed = ((seed * 31) + s.charCodeAt(i)) >>> 0;
  }
  for (let i = list.length - 1; i > 0; i -= 1) {
    seed = ((seed * 1664525) + 1013904223) >>> 0;
    const j = seed % (i + 1);
    const tmp = list[i];
    list[i] = list[j];
    list[j] = tmp;
  }
  return list;
}

function getQuestionsForRole_(roleKey) {
  const normalized = String(roleKey || 'SALES').trim().toUpperCase().replace(/[\s-]+/g, '_');
  if (INTERVIEW_QUESTION_BANK_[normalized]) return { roleKey: normalized, questions: INTERVIEW_QUESTION_BANK_[normalized] };
  if (normalized.indexOf('ACCOUNT') === 0) return { roleKey: 'ACCOUNTS', questions: INTERVIEW_QUESTION_BANK_.ACCOUNTS };
  if (normalized.indexOf('PROD') === 0 || normalized.indexOf('QC') === 0 || normalized.indexOf('SUPERVISOR') === 0) {
    return { roleKey: 'PRODUCTION', questions: INTERVIEW_QUESTION_BANK_.PRODUCTION };
  }
  if (normalized.indexOf('STORE') === 0 || normalized.indexOf('INVENTORY') === 0 || normalized.indexOf('WAREHOUSE') === 0) {
    return { roleKey: 'STORE', questions: INTERVIEW_QUESTION_BANK_.STORE };
  }
  if (normalized.indexOf('ECOM') === 0 || normalized.indexOf('MARKET') === 0) {
    return { roleKey: 'ECOMMERCE', questions: INTERVIEW_QUESTION_BANK_.ECOMMERCE };
  }
  if (normalized.indexOf('BACK') === 0 || normalized.indexOf('OFFICE') === 0) {
    return { roleKey: 'BACK_OFFICE', questions: INTERVIEW_QUESTION_BANK_.BACK_OFFICE };
  }
  if (normalized.indexOf('GRAPH') === 0 || normalized.indexOf('DESIGN') !== -1) {
    return { roleKey: 'GRAPHIC_DESIGN', questions: INTERVIEW_QUESTION_BANK_.GRAPHIC_DESIGN };
  }
  if (normalized === 'HR' || normalized.indexOf('HR_') === 0 || normalized.indexOf('HUMAN') !== -1 || normalized.indexOf('RECRUIT') !== -1) {
    return { roleKey: 'HR', questions: INTERVIEW_QUESTION_BANK_.HR };
  }
  if (normalized.indexOf('SUPPORT') !== -1 || normalized.indexOf('SERVICE') !== -1 || normalized.indexOf('CUSTOMER') !== -1) {
    return { roleKey: 'CUSTOMER_SUPPORT', questions: INTERVIEW_QUESTION_BANK_.CUSTOMER_SUPPORT };
  }
  if (normalized.indexOf('DISPATCH') !== -1 || normalized.indexOf('LOGIST') !== -1 || normalized.indexOf('PACK') !== -1) {
    return { roleKey: 'DISPATCH', questions: INTERVIEW_QUESTION_BANK_.DISPATCH };
  }
  return { roleKey: 'SALES', questions: INTERVIEW_QUESTION_BANK_.SALES };
}

function findQuestionById_(questionId) {
  const roles = Object.keys(INTERVIEW_QUESTION_BANK_);
  for (let r = 0; r < roles.length; r += 1) {
    const list = INTERVIEW_QUESTION_BANK_[roles[r]];
    for (let i = 0; i < list.length; i += 1) {
      if (list[i].id === questionId) return list[i];
    }
  }
  return null;
}

function findInterviewRowByHash_(sheet, tokenHash) {
  const headers = getHeaderMap_(sheet);
  if (!headers.Token_Hash || sheet.getLastRow() < 2) return 0;
  const rows = sheet.getRange(2, headers.Token_Hash, sheet.getLastRow() - 1, 1).getValues();
  for (let i = 0; i < rows.length; i += 1) {
    if (String(rows[i][0] || '') === tokenHash) return i + 2;
  }
  return 0;
}

function readRowAsObject_(sheet, rowIndex, headers) {
  const values = sheet.getRange(rowIndex, 1, 1, Object.keys(headers).length).getValues()[0];
  const obj = {};
  Object.keys(headers).forEach(function (key) {
    obj[key] = values[headers[key] - 1];
  });
  return obj;
}

function writeObjectToRow_(sheet, rowIndex, headers, obj) {
  const row = Object.keys(headers).map(function (key) {
    return obj[key] === undefined || obj[key] === null ? '' : obj[key];
  });
  sheet.getRange(rowIndex, 1, 1, row.length).setValues([row]);
}

function buildInterviewInviteHtml_(details) {
  const meetUrl = safeHttpsUrl_(details.meetLink);
  const docUrl = safeHttpsUrl_(details.docUrl);
  const testUrl = safeHttpsUrl_(details.testUrl);
  const rows = [
    ['Candidate', details.candidateName],
    ['Role', details.roleApplied],
  ];
  if (details.whenLabel) rows.push(['Interview Time', details.whenLabel]);
  if (details.durationMinutes) rows.push(['Test Duration', details.durationMinutes + ' minutes']);

  const tableRows = rows.map(function (pair) {
    return '<tr><td style="padding:8px 12px;border-bottom:1px solid #e6edf5;color:#5a6e85;font-size:12px;font-weight:700;width:130px">'
      + escapeEmailHtml_(pair[0]) + '</td><td style="padding:8px 12px;border-bottom:1px solid #e6edf5;color:#172d4a;font-size:13px">'
      + escapeEmailHtml_(pair[1]) + '</td></tr>';
  }).join('');

  const buttons = [];
  if (safeHttpsUrl_(details.lobbyUrl)) {
    buttons.push('<a href="' + escapeEmailHtml_(safeHttpsUrl_(details.lobbyUrl)) + '" style="display:inline-block;padding:11px 18px;border-radius:8px;background:#092d60;color:#fff;text-decoration:none;font-weight:700;font-size:13px;margin:4px 8px 4px 0">Open Meeting Room</a>');
  }
  if (meetUrl) {
    buttons.push('<a href="' + escapeEmailHtml_(meetUrl) + '" style="display:inline-block;padding:11px 18px;border-radius:8px;background:#17764b;color:#fff;text-decoration:none;font-weight:700;font-size:13px;margin:4px 8px 4px 0">Join Google Meet</a>');
  }
  if (testUrl) {
    buttons.push('<a href="' + escapeEmailHtml_(testUrl) + '" style="display:inline-block;padding:11px 18px;border-radius:8px;background:#1762ad;color:#fff;text-decoration:none;font-weight:700;font-size:13px;margin:4px 8px 4px 0">Start Assessment Test</a>');
  }
  if (docUrl) {
    buttons.push('<a href="' + escapeEmailHtml_(docUrl) + '" style="display:inline-block;padding:11px 16px;border-radius:8px;background:#edf4ff;border:1px solid #b9d3f2;color:#092d60;text-decoration:none;font-weight:700;font-size:13px;margin:4px 0">Open Interview Doc</a>');
  }

  const headerHtml = typeof buildBrandedEmailHeader_ === 'function'
    ? buildBrandedEmailHeader_(details.appOrigin, 'Interview & Assessment Invitation', 'MAHALAXMI ENTERPRISE · HIRING')
    : ('<div style="background:linear-gradient(105deg,#082958,#184d86);color:#fff;padding:18px 22px">'
      + '<div style="font-size:11px;letter-spacing:1.4px;opacity:.85;font-weight:700">MAHALAXMI ENTERPRISE · HIRING</div>'
      + '<div style="font-size:18px;font-weight:700;margin-top:4px">Interview & Assessment Invitation</div></div>');

  return '<div style="font-family:Arial,sans-serif;background:#f3f6fa;padding:18px">'
    + '<div style="max-width:600px;margin:0 auto;background:#fff;border:1px solid #dfe6ef;border-radius:12px;overflow:hidden">'
    + headerHtml
    + '<div style="padding:20px 22px;color:#172d4a;font-size:13px;line-height:1.55">'
    + '<p style="margin:0 0 12px">Hello <strong>' + escapeEmailHtml_(details.candidateName) + '</strong>,</p>'
    + '<p style="margin:0 0 14px">Thank you for your interest in joining <strong>Mahalaxmi Enterprise</strong>. Below are your interview and practical assessment details:</p>'
    + '<table style="width:100%;border-collapse:collapse;border:1px solid #e6edf5;margin:0 0 16px">' + tableRows + '</table>'
    + (buttons.length ? '<div style="margin:0 0 14px">' + buttons.join('') + '</div>' : '')
    + (testUrl ? '<p style="margin:0 0 12px;font-size:11px;color:#7e520e;background:#fffaf0;border:1px solid #eed8aa;padding:8px 10px;border-radius:7px"><strong>Note:</strong> The assessment link is single-use, timed, and tracks tab switching. Please keep this window open until you submit.</p>' : '')
    + '<p style="margin:0;color:#4a6078">Best wishes,<br/><strong>Mahalaxmi Enterprise HR Team</strong></p></div>'
    + '<div style="background:#f6f9fc;color:#718198;padding:11px 22px;font-size:11px;border-top:1px solid #e6edf5">Sent securely via Mahalaxmi Enterprise ERP</div></div></div>';
}

function createInterviewAssessment(payload) {
  const adminEmail = requireAdmin_();
  if (!payload || typeof payload !== 'object') {
    throw new Error('Interview details are required.');
  }
  const candidateName = String(payload.candidateName || '').replace(/[\r\n]+/g, ' ').trim();
  if (!candidateName || candidateName.length > 100) {
    throw new Error('Enter a valid candidate name.');
  }
  const candidateEmail = String(payload.candidateEmail || '').trim().toLowerCase();
  if (!candidateEmail || candidateEmail.length > 254 || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(candidateEmail)) {
    throw new Error('Enter a valid candidate email address.');
  }
  const rolePack = getQuestionsForRole_(payload.roleApplied);
  const experienceLevel = getExperienceLevel_(payload.experienceLevel);
  const levelProfile = EXPERIENCE_PROFILES_[experienceLevel];
  const durationMinutes = Math.min(45, Math.max(5, Math.round(Number(payload.durationMinutes) || levelProfile.durationMinutes)));
  const docUrl = safeHttpsUrl_(payload.docUrl);
  if (payload.docUrl && !docUrl) {
    throw new Error('Document / Resume link must start with https://.');
  }
  const expiryHours = Math.min(168, Math.max(1, Math.round(Number(payload.expiryHours) || 48)));
  const baseUrl = safeHttpsUrl_(payload.appOrigin) || '';
  const scheduleMeet = payload.scheduleMeet !== false && Boolean(payload.interviewAt);
  const sendInviteEmail = payload.sendInviteEmail !== false;

  const rawToken = generateShortCode_(10);
  const tokenHash = hashAssessmentToken_(rawToken);
  const testUrl = baseUrl ? (baseUrl.replace(/\/+$/, '') + '/t/' + encodeURIComponent(rawToken)) : '';

  const pickedBank = selectBalancedBankQuestions_(rolePack.questions, levelProfile, rawToken);
  const generatedList = generateDynamicQuestions_(rolePack.roleKey, experienceLevel).map(function (gq, idx) {
    return Object.assign({}, gq, { difficulty: idx === 0 ? 'MEDIUM' : 'HARD' });
  });
  const generatedMap = {};
  generatedList.forEach(function (gq) { generatedMap[gq.id] = gq; });
  const shuffledQuestions = deterministicShuffle_(pickedBank.concat(generatedList), rawToken + ':all');
  const difficultyMix = shuffledQuestions.reduce(function (acc, q) {
    const d = q.difficulty === 'EASY' ? 'easy' : (q.difficulty === 'HARD' ? 'hard' : 'medium');
    acc[d] += 1;
    return acc;
  }, { easy: 0, medium: 0, hard: 0 });
  const questionIds = shuffledQuestions.map(function (q) { return q.id; });
  const optionOrders = {};
  shuffledQuestions.forEach(function (q) {
    const idxs = q.options.map(function (_opt, i) { return i; });
    optionOrders[q.id] = deterministicShuffle_(idxs, rawToken + ':' + q.id);
  });

  let meetLink = '';
  let lobbyUrl = '';
  let calendarLink = '';
  let whenLabel = '';
  let meetNote = '';
  if (scheduleMeet) {
    const meetResult = scheduleErpMeeting({
      moduleName: 'Team',
      title: 'Interview — ' + candidateName + ' (' + rolePack.roleKey + ')',
      startAt: String(payload.interviewAt || ''),
      durationMinutes: Math.min(120, Math.max(15, Math.round(Number(payload.meetDurationMinutes) || 30))),
      attendees: [candidateEmail],
      description: 'Interview for ' + rolePack.roleKey + ' role.'
        + (docUrl ? '\nResume / Doc: ' + docUrl : '')
        + (testUrl ? '\nAssessment Link: ' + testUrl : ''),
      docUrl: docUrl,
      appOrigin: baseUrl,
      createMeetLink: true,
      sendConfirmationEmail: false,
      updateFollowup: false,
    });
    meetLink = meetResult.meetLink || '';
    lobbyUrl = meetResult.lobbyUrl || '';
    calendarLink = meetResult.calendarLink || '';
    whenLabel = meetResult.whenLabel || '';
    meetNote = meetResult.meetNote || '';
  }

  const now = new Date();
  const expiresAt = new Date(now.getTime() + expiryHours * 3600000);
  const recordId = Utilities.getUuid();
  const sheet = ensureInterviewSheet_();
  const headers = getHeaderMap_(sheet);
  const rowObj = {
    ID: recordId,
    Created_At: now,
    Updated_At: now,
    Employee_ID: typeof getEmployeeId_ === 'function' ? getEmployeeId_(adminEmail) : adminEmail,
    Candidate_Name: candidateName,
    Candidate_Email: candidateEmail,
    Role_Applied: rolePack.roleKey,
    Token_Hash: tokenHash,
    Meet_Link: meetLink,
    Calendar_Link: calendarLink,
    Doc_URL: docUrl,
    Interview_At: whenLabel || String(payload.interviewAt || ''),
    Duration_Minutes: durationMinutes,
    Question_IDs_JSON: JSON.stringify(questionIds),
    Generated_Questions_JSON: JSON.stringify(generatedMap),
    Option_Order_JSON: JSON.stringify(optionOrders),
    Answers_JSON: '',
    Experience_Level: experienceLevel,
    Pass_Cutoff: levelProfile.passCutoff,
    Verdict: 'PENDING',
    Score: 0,
    Max_Score: questionIds.length,
    Percentage: 0,
    Tab_Switches: 0,
    Status: 'INVITED',
    Expires_At: expiresAt,
    Started_At: '',
    Submitted_At: '',
  };
  sheet.appendRow(Object.keys(headers).map(function (key) {
    const val = rowObj[key] === undefined ? '' : rowObj[key];
    return typeof safeSheetValue_ === 'function' ? safeSheetValue_(val) : val;
  }));

  let emailSent = false;
  if (sendInviteEmail && typeof MailApp !== 'undefined' && typeof MailApp.sendEmail === 'function') {
    try {
      const quota = typeof MailApp.getRemainingDailyQuota === 'function' ? MailApp.getRemainingDailyQuota() : 100;
      if (quota > 0) {
        const plain = [
          'Hello ' + candidateName + ',',
          '',
          'Your interview & assessment with Mahalaxmi Enterprise (' + rolePack.roleKey + ') is ready.',
          whenLabel ? ('Interview Time: ' + whenLabel) : '',
          'Test Duration: ' + durationMinutes + ' minutes (single-use link)',
          meetLink ? ('Google Meet: ' + meetLink) : '',
          testUrl ? ('Start Assessment: ' + testUrl) : '',
          docUrl ? ('Interview Doc / Resume: ' + docUrl) : '',
          '',
          'Best wishes,',
          'Mahalaxmi Enterprise HR Team',
        ].filter(Boolean).join('\n');

        MailApp.sendEmail({
          to: candidateEmail,
          subject: 'Interview & Assessment Invite — ' + rolePack.roleKey + ' | Mahalaxmi Enterprise',
          body: plain,
          htmlBody: buildInterviewInviteHtml_({
            candidateName: candidateName,
            roleApplied: rolePack.roleKey,
            whenLabel: whenLabel,
            durationMinutes: durationMinutes,
            lobbyUrl: lobbyUrl,
            meetLink: meetLink,
            docUrl: docUrl,
            testUrl: testUrl,
            appOrigin: baseUrl,
          }),
          name: 'Mahalaxmi Enterprise',
        });
        emailSent = true;
      }
    } catch (_ignoredMail) { /* keep assessment saved even if MailApp fails */ }
  }

  if (typeof appendAuditLog_ === 'function') {
    try {
      appendAuditLog_(adminEmail, 'CREATE_INTERVIEW_ASSESSMENT', INTERVIEW_SHEET_NAME_, recordId, null, {
        candidateName: candidateName,
        candidateEmail: candidateEmail,
        roleApplied: rolePack.roleKey,
        meetLink: meetLink,
        emailSent: emailSent,
      });
    } catch (_ignoredAudit) { /* ignore audit error */ }
  }

  return {
    id: recordId,
    candidateName: candidateName,
    candidateEmail: candidateEmail,
    roleApplied: rolePack.roleKey,
    experienceLevel: experienceLevel,
    passCutoff: levelProfile.passCutoff,
    durationMinutes: durationMinutes,
    questionCount: questionIds.length,
    dynamicQuestionCount: generatedList.length,
    difficultyMix: difficultyMix,
    meetLink: meetLink,
    lobbyUrl: lobbyUrl,
    calendarLink: calendarLink,
    docUrl: docUrl,
    whenLabel: whenLabel,
    testToken: rawToken,
    testUrl: testUrl,
    emailSent: emailSent,
    meetNote: meetNote,
    expiresAt: expiresAt.toISOString(),
  };
}

function listInterviewAssessments() {
  requireAdmin_();
  const sheet = ensureInterviewSheet_();
  if (sheet.getLastRow() < 2) return { assessments: [], roles: Object.keys(INTERVIEW_QUESTION_BANK_) };
  const headers = getHeaderMap_(sheet);
  const rows = sheet.getRange(2, 1, sheet.getLastRow() - 1, sheet.getLastColumn()).getValues();
  const nowMs = Date.now();
  const assessments = rows.map(function (row) {
    const expRaw = row[headers.Expires_At - 1];
    const expDate = expRaw instanceof Date ? expRaw : new Date(String(expRaw || ''));
    let status = String(row[headers.Status - 1] || 'INVITED');
    if (status === 'INVITED' && !isNaN(expDate.getTime()) && expDate.getTime() < nowMs) {
      status = 'EXPIRED';
    }
    return {
      id: String(row[headers.ID - 1] || ''),
      candidateName: String(row[headers.Candidate_Name - 1] || ''),
      candidateEmail: String(row[headers.Candidate_Email - 1] || ''),
      roleApplied: String(row[headers.Role_Applied - 1] || ''),
      meetLink: safeHttpsUrl_(row[headers.Meet_Link - 1]),
      calendarLink: safeHttpsUrl_(row[headers.Calendar_Link - 1]),
      docUrl: safeHttpsUrl_(row[headers.Doc_URL - 1]),
      interviewAt: String(row[headers.Interview_At - 1] || ''),
      durationMinutes: Number(row[headers.Duration_Minutes - 1] || 12),
      experienceLevel: headers.Experience_Level ? String(row[headers.Experience_Level - 1] || 'JUNIOR') : 'JUNIOR',
      passCutoff: headers.Pass_Cutoff ? Number(row[headers.Pass_Cutoff - 1] || 65) : 65,
      verdict: headers.Verdict ? String(row[headers.Verdict - 1] || 'PENDING') : 'PENDING',
      score: Number(row[headers.Score - 1] || 0),
      maxScore: Number(row[headers.Max_Score - 1] || 0),
      percentage: Number(row[headers.Percentage - 1] || 0),
      tabSwitches: Number(row[headers.Tab_Switches - 1] || 0),
      status: status,
      submittedAt: row[headers.Submitted_At - 1] instanceof Date
        ? row[headers.Submitted_At - 1].toISOString()
        : String(row[headers.Submitted_At - 1] || ''),
      createdAt: row[headers.Created_At - 1] instanceof Date
        ? row[headers.Created_At - 1].toISOString()
        : String(row[headers.Created_At - 1] || ''),
    };
  }).reverse().slice(0, 100);
  return { assessments: assessments, roles: Object.keys(INTERVIEW_QUESTION_BANK_) };
}

function getPublicAssessment_(rawToken) {
  const token = String(rawToken || '').trim();
  if (!token || !/^[A-Za-z0-9_-]{8,128}$/.test(token)) {
    throw new Error('This assessment link is invalid.');
  }
  const sheet = ensureInterviewSheet_();
  const tokenHash = hashAssessmentToken_(token);
  const rowIndex = findInterviewRowByHash_(sheet, tokenHash);
  if (!rowIndex) throw new Error('This assessment link was not found or has been removed.');

  const headers = getHeaderMap_(sheet);
  const rec = readRowAsObject_(sheet, rowIndex, headers);
  const status = String(rec.Status || 'INVITED');
  if (status === 'SUBMITTED') {
    throw new Error('This assessment has already been submitted. Thank you!');
  }
  const expDate = rec.Expires_At instanceof Date ? rec.Expires_At : new Date(String(rec.Expires_At || ''));
  if (!isNaN(expDate.getTime()) && expDate.getTime() < Date.now()) {
    throw new Error('This assessment link has expired. Please contact HR.');
  }

  const questionIds = JSON.parse(String(rec.Question_IDs_JSON || '[]'));
  const generatedMap = rec.Generated_Questions_JSON ? JSON.parse(String(rec.Generated_Questions_JSON)) : {};
  const optionOrders = JSON.parse(String(rec.Option_Order_JSON || '{}'));
  const questions = questionIds.map(function (qId) {
    const q = findQuestionInRecord_(qId, generatedMap);
    if (!q) return null;
    const order = Array.isArray(optionOrders[qId]) ? optionOrders[qId] : q.options.map(function (_o, idx) { return idx; });
    return {
      id: q.id,
      prompt: q.prompt,
      options: order.map(function (origIdx) { return q.options[origIdx]; }),
    };
  }).filter(Boolean);

  if (!rec.Started_At) {
    rec.Started_At = new Date();
    rec.Status = 'IN_PROGRESS';
    rec.Updated_At = new Date();
    writeObjectToRow_(sheet, rowIndex, headers, rec);
  }

  return {
    candidateName: String(rec.Candidate_Name || ''),
    roleApplied: String(rec.Role_Applied || ''),
    durationMinutes: Number(rec.Duration_Minutes || 12),
    docUrl: safeHttpsUrl_(rec.Doc_URL),
    questions: questions,
  };
}

function submitPublicAssessment_(rawToken, answers, tabSwitches) {
  const token = String(rawToken || '').trim();
  if (!token || !/^[A-Za-z0-9_-]{8,128}$/.test(token)) {
    throw new Error('This assessment link is invalid.');
  }
  const lock = LockService.getScriptLock();
  lock.waitLock(20000);
  try {
    const sheet = ensureInterviewSheet_();
    const tokenHash = hashAssessmentToken_(token);
    const rowIndex = findInterviewRowByHash_(sheet, tokenHash);
    if (!rowIndex) throw new Error('This assessment link was not found.');

    const headers = getHeaderMap_(sheet);
    const rec = readRowAsObject_(sheet, rowIndex, headers);
    if (String(rec.Status || '') === 'SUBMITTED') {
      throw new Error('This assessment has already been submitted.');
    }

    const questionIds = JSON.parse(String(rec.Question_IDs_JSON || '[]'));
    const generatedMap = rec.Generated_Questions_JSON ? JSON.parse(String(rec.Generated_Questions_JSON)) : {};
    const optionOrders = JSON.parse(String(rec.Option_Order_JSON || '{}'));
    const submittedMap = (answers && typeof answers === 'object' && !Array.isArray(answers)) ? answers : {};
    let score = 0;
    const sanitizedAnswers = {};
    questionIds.forEach(function (qId) {
      const q = findQuestionInRecord_(qId, generatedMap);
      if (!q) return;
      const chosenShuffledIdx = submittedMap[qId];
      if (chosenShuffledIdx === undefined || chosenShuffledIdx === null || chosenShuffledIdx === '') return;
      const idx = Number(chosenShuffledIdx);
      const order = Array.isArray(optionOrders[qId]) ? optionOrders[qId] : q.options.map(function (_o, i) { return i; });
      if (!isFinite(idx) || idx < 0 || idx >= order.length) return;
      const origIdx = order[Math.floor(idx)];
      sanitizedAnswers[qId] = origIdx;
      if (origIdx === q.answer) score += 1;
    });

    const maxScore = questionIds.length;
    const percentage = maxScore > 0 ? Math.round((score / maxScore) * 100) : 0;
    const safeTabs = Math.max(0, Math.min(999, Math.round(Number(tabSwitches) || 0)));
    const passCutoff = Number(rec.Pass_Cutoff || 65);
    const verdict = safeTabs >= 3
      ? 'REVIEW'
      : (percentage >= passCutoff ? 'PASS' : 'FAIL');
    const now = new Date();
    rec.Answers_JSON = JSON.stringify(sanitizedAnswers);
    rec.Score = score;
    rec.Max_Score = maxScore;
    rec.Percentage = percentage;
    rec.Tab_Switches = safeTabs;
    rec.Verdict = verdict;
    rec.Status = 'SUBMITTED';
    rec.Submitted_At = now;
    rec.Updated_At = now;
    writeObjectToRow_(sheet, rowIndex, headers, rec);

    if (typeof MailApp !== 'undefined' && typeof MailApp.sendEmail === 'function') {
      try {
        const admins = typeof getEmailList_ === 'function'
          ? getEmailList_(PropertiesService.getScriptProperties().getProperty('ADMIN_EMAILS'))
          : [];
        if (admins.length && (typeof MailApp.getRemainingDailyQuota !== 'function' || MailApp.getRemainingDailyQuota() > 0)) {
          MailApp.sendEmail({
            to: admins[0],
            subject: 'Assessment [' + verdict + ']: ' + rec.Candidate_Name + ' (' + percentage + '%)',
            body: [
              'Candidate: ' + rec.Candidate_Name + ' (' + rec.Candidate_Email + ')',
              'Role: ' + rec.Role_Applied + ' · Level: ' + (rec.Experience_Level || 'JUNIOR'),
              'Score: ' + score + ' / ' + maxScore + ' (' + percentage + '% · Pass Cutoff: ' + passCutoff + '%)',
              'Auto Verdict: ' + verdict,
              'Tab Switches: ' + safeTabs,
            ].join('\n'),
            name: 'Mahalaxmi Enterprise ERP',
          });
        }
      } catch (_ignoredNotify) { /* keep submission saved */ }
    }

    return {
      submitted: true,
      candidateName: String(rec.Candidate_Name || ''),
      roleApplied: String(rec.Role_Applied || ''),
      message: 'Thank you! Your assessment has been submitted to Mahalaxmi Enterprise HR.',
    };
  } finally {
    lock.releaseLock();
  }
}
