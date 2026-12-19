// Navrang Jewellers — versioned, plain-English changelog.
// Structure mirrors the Gattuwala ERP "What's New" tab:
//   { version, date, title, changes: [{ emoji, what, eli5 }] }
// `eli5` = explain like I'm 5 — no jargon, real-life comparison.
// Newest entries go at the bottom; the Updates page reverses them for display.

const CHANGELOG = [
  {
    version: 'v1.0.0',
    date: '2026-08-01',
    title: 'The ERP Takes Shape',
    changes: [
      {
        emoji: '🧾',
        what: 'Billing and POS',
        eli5: 'The counter where you make bills. Pick items, add gold rate, print the bill — like a super-fast calculator that remembers everything.',
      },
      {
        emoji: '📦',
        what: 'Stock with RFID tags',
        eli5: 'Every piece of jewellery gets a tag number, like a roll number in school. You can find any piece by its number.',
      },
      {
        emoji: '🔁',
        what: 'Challans and delivery',
        eli5: 'When gold goes out to a karigar and comes back, both trips are written down — so nothing is ever "lost in transit".',
      },
      {
        emoji: '👥',
        what: 'Customers, suppliers and advances',
        eli5: 'One address book for everyone. If a customer pays money in advance, we remember it — like a shop deposit box with their name on it.',
      },
    ],
  },
  {
    version: 'v1.1.0',
    date: '2026-09-10',
    title: 'Owner Tools and Cashfree',
    changes: [
      {
        emoji: '💳',
        what: 'Online payment links (Cashfree)',
        eli5: 'Your customer gets a secure link and pays by UPI or card. The money comes to your account — like a card machine that works over WhatsApp.',
      },
      {
        emoji: '🔒',
        what: 'Money is only marked paid when it truly is',
        eli5: 'A screen or a screenshot can never mark a bill paid. Only after the money actually reaches your bank (with a bank reference) does an admin post it. Like not handing over gold until the cash is physically in the drawer.',
      },
      {
        emoji: '📊',
        what: 'Gold stock study for your CA',
        eli5: 'A printable page showing exactly how much gold you hold, split by purity, with net and fine weight — the sheet you hand to your accountant.',
      },
      {
        emoji: '✨',
        what: 'AI search (ask your data questions)',
        eli5: 'You type a question in plain language — "how many customers do I have?" — and the computer answers from your own records.',
      },
    ],
  },
  {
    version: 'v1.2.0',
    date: '2026-09-25',
    title: 'Advances, Print Charges and Cleanups',
    changes: [
      {
        emoji: '🗑️',
        what: 'Used-up advances disappear',
        eli5: 'When a customer\'s advance money is fully used by a bill, that empty entry vanishes from the list — like tearing up a used-up coupon instead of keeping the torn bits in your drawer.',
      },
      {
        emoji: '✅',
        what: 'Advance money always comes back if a bill is cancelled',
        eli5: 'If you cancel that bill later, the system automatically re-creates the advance with the exact money returned. Nothing is ever lost.',
      },
      {
        emoji: '🧮',
        what: 'Every advance shows in one list',
        eli5: 'You used to miss an advance if you were looking at a different screen. Now every advance shows in one list, each clearly marked with the counter it came from.',
      },
      {
        emoji: '🖨️',
        what: 'BIS hallmark charge updated to ₹75',
        eli5: 'The government raised the hallmark fee, so the app now charges the new rate automatically.',
      },
    ],
  },
  {
    version: 'v1.3.0',
    date: '2026-09-27',
    title: 'Bug Hunt: Things That Were Quietly Broken',
    changes: [
      {
        emoji: '🔍',
        what: 'Sold items now appear when you search them',
        eli5: 'Some sold pieces were invisible in the Stock list because the app wrote down their bill in two different ways. It now understands both — like a clerk who can read both the bill number and the account number.',
      },
      {
        emoji: '📥',
        what: 'Ledger export (CSV / Excel) fixed',
        eli5: 'The download button for your supplier ledger used to fail every single time. It works now.',
      },
      {
        emoji: '📆',
        what: 'Monthly CA report fixed',
        eli5: 'The monthly summary used to work once and then crash. It now runs reliably every time you open it.',
      },
      {
        emoji: '🧹',
        what: 'October 2025 test junk removed',
        eli5: 'Fake test records from when the app was being built were sitting in your books. Removed — but I checked carefully first and kept 4 real records that were mixed in with them.',
      },
    ],
  },
  {
    version: 'v1.4.0',
    date: '2026-09-28',
    title: 'AI Search Actually Works Now',
    changes: [
      {
        emoji: '🧠',
        what: 'AI search memory refreshed',
        eli5: 'The AI was answering from a half-empty notebook — it could only see 154 of your 285 customers. I refilled the notebook with everything, and set it to refill itself automatically every 4 hours.',
      },
      {
        emoji: '🔢',
        what: 'Count questions give the true number',
        eli5: 'Ask "how many customers?" and it now answers "285" instead of counting the few papers it happened to be holding.',
      },
      {
        emoji: '🔌',
        what: 'Use any AI provider you like',
        eli5: 'Settings → AI Assistant. Type your AI service web address and key, press "Fetch models" to see the full list (hundreds), pick one, press Test. No technician needed.',
      },
      {
        emoji: '🤖',
        what: 'Right model name shown',
        eli5: 'The app used to claim it was using a model it wasn\'t. Now it tells you the truth about which brain is answering.',
      },
    ],
  },
  {
    version: 'v1.5.0',
    date: '2026-09-28',
    title: 'Business Insights — Eight New Owner Screens',
    changes: [
      {
        emoji: '🩺',
        what: 'Data Health',
        eli5: 'A health check-up for your books: are any sold pieces pointing at bills that no longer exist? Is the AI index fresh? Green ticks mean all good.',
      },
      {
        emoji: '⏳',
        what: 'Stock Ageing and Dead Stock',
        eli5: 'Shows how long each unsold piece has been sitting. Anything older than 90 days is listed as "dead stock" — like a shopkeeper noticing which items have been on the shelf since last Diwali.',
      },
      {
        emoji: '👯',
        what: 'Duplicate Bill Detector',
        eli5: 'Flags when the same customer was billed the same amount twice within a few days — a safety net against accidentally charging someone twice.',
      },
      {
        emoji: '🏭',
        what: 'Supplier Activity',
        eli5: 'Which supplier sent how much, how much has been settled, and when they last sent something. One table instead of hunting through papers.',
      },
      {
        emoji: '💵',
        what: 'Cash Check',
        eli5: 'Shows how much cash you collected by each payment method and how much was deposited — like counting the drawer at closing time.',
      },
      {
        emoji: '📜',
        what: 'Activity Log',
        eli5: 'Who did what and when — a visitor book for the whole system.',
      },
      {
        emoji: '🔎',
        what: 'Quick Search',
        eli5: 'One search box for customers, suppliers, bills and stock tags. Type a name or number and everything related appears at once.',
      },
      {
        emoji: '📋',
        what: 'This What\'s New tab',
        eli5: 'Every update written in plain language, newest first with a LATEST tag — so you always know what changed and why it matters.',
      },
    ],
  },
  {
    version: 'v1.6.0',
    date: '2026-09-28',
    title: 'AI Search Answers Even When There Is Nothing to Show',
    changes: [
      {
        emoji: '🤖',
        what: 'AI Search no longer gives up silently',
        eli5: 'Before, if you asked "Aaj ke finalized bills kaun se hain?" and no bill was finalised that day, the app said "Koi relevant records nahi mila. Please check manually." — and never actually asked the AI. It now answers properly: "Aaj koi bill finalize nahi hua", and tells you the latest bill instead. Like a shop assistant who says "no sales today, but yesterday\'s last bill was number 116" instead of shrugging.',
      },
      {
        emoji: '🧮',
        what: 'AI knows today\'s numbers',
        eli5: 'The assistant is now told exactly how many bills were made today and how many were finalised today, straight from the books — so "aaj" questions get a real number, not a guess.',
      },
      {
        emoji: '🔤',
        what: 'All embedding models now appear in Settings',
        eli5: 'The AI Assistant settings list was hiding most of the "embedding" models (the ones that help search understand meaning) because their names did not contain the word "embed" — models like baai/bge-m3, gte and e5 were invisible. They all show up now (about 34 of them), so you can pick the one you actually wanted.',
      },
    ],
  },
  {
    version: 'v1.7.0',
    date: '2026-09-28',
    title: 'HUID Manager Import in Stock Items Now Works Properly',
    changes: [
      {
        emoji: '🔁',
        what: 'A HUID you already imported can no longer be picked again',
        eli5: 'Say a piece set has 3 pieces. You imported HUID ABC123 into piece 1, then opened Find HUID again for piece 2 \u2014 ABC123 was still being offered. If you picked it a second time, the one HUID ended up on two pieces and saving failed, so the HUID was never moved out of the HUID Manager and came back again and again. Now once a HUID is imported, it shows as already used and cannot be chosen twice.',
      },
      {
        emoji: '🔒',
        what: 'Only HUIDs matching the item purity are offered',
        eli5: 'A 22K stock item can only be given a 916 (22K) HUID. Before, you could switch the filter and pick a HUID of the wrong purity \u2014 which the system can never accept, so the whole bill failed at the last step with a confusing message. Now the purity is fixed to the item, so only valid HUIDs can be picked.',
      },
      {
        emoji: '💬',
        what: 'Clear messages when an imported HUID detail does not match',
        eli5: 'Earlier, if something did not match, the message was \u201cHUID changed in HUID Manager. Reopen the search\u201d \u2014 which tells you nothing. Now it says exactly what is different, for example \u201cweight is 2.673g in HUID Manager but 2.7g on this piece\u201d, and tells you to either match it or press Clear import and type the HUID by hand.',
      },
    ],
  },
  {
    version: 'v1.8.0',
    date: '2026-09-28',
    title: 'Choose What Happens to Stock When You Cancel a Bill',
    changes: [
      {
        emoji: '\u2753',
        what: 'Deleting a bill made from stock items now asks you first',
        eli5: 'When a bill used real tagged pieces, deleting it now shows a question with two clear choices: "Delete bill + put pieces back in stock" or "Delete bill + keep pieces sold". Before, it silently always put the pieces back in stock \u2014 even when the sale really happened and the goods never came back, which wrongly put them up for sale again. It also lists the affected tag numbers so you can see exactly which pieces are involved.',
      },
      {
        emoji: '\uD83D\uDCE4',
        what: 'Send a piece\u2019s HUIDs to the HUID Manager on demand',
        eli5: 'A pendant set that came back from a cancelled bill still held its HUID numbers. There is now a way to send those HUIDs into the HUID Manager library so they can be used again on other stock. Some sales already did this automatically; now you can do it yourself whenever you need to.',
      },
      {
        emoji: '\u26A0\uFE0F',
        what: 'Warns when the same HUID sits on two pieces',
        eli5: 'A HUID number belongs to exactly one physical piece. When sending HUIDs to the Manager, the system now tells you if any of those numbers are already used on another tag, so two pieces cannot quietly share one HUID.',
      },
    ],
  },
  {
    version: 'v1.9.0',
    date: '2026-09-29',
    title: 'The Bill Now Says the Same Hallmark Charge We Actually Charge',
    changes: [
      {
        emoji: '\uD83D\uDD16',
        what: 'Hallmark charge is \u20B975 per piece everywhere, including the printed bill',
        eli5: 'The government hallmarking fee is \u20B975 per piece. The system was already charging \u20B975 \u2014 but the small print at the bottom of the bill still said \u201cHallmarking charges Rs. 45/- per piece\u201d. So the paper and the books disagreed. Now the charge, the settings and the printed line all come from one single number, so they can never drift apart again. If the government changes the fee, it is now changed in exactly one place.',
      },
      {
        emoji: '\uD83D\uDCB0',
        what: 'Advance money can be used on any bill, not just where it was received',
        eli5: 'When a customer pays money in advance, that money used to be locked to the counter where it was taken. If the same customer later bought something at the other counter, the advance could not be applied and you had to settle it by hand. Now the advance can be used on any bill for that customer. Two protections stay exactly as they were: the money can only ever be used for the SAME customer, and only against a bill that really exists. Nothing can be spent twice.',
      },
      {
        emoji: '\uD83D\uDEE1\uFE0F',
        what: 'Updating the app is now much safer',
        eli5: 'Updates used to be a hand-typed sequence of commands, and one wrong step once nearly damaged the database. There is now a single command that checks everything first (is the server healthy, is there enough memory, is any work unfinished), takes a restore point before touching anything, and checks the shop is working afterwards. If anything looks wrong it stops and tells you, instead of carrying on. Going back to the previous version takes under a minute and needs no rebuilding.',
      },
    ],
  },
  {
    version: 'v2.0.0',
    date: '2026-10-14',
    title: 'Turn a Pile of Exhibition Cards into Suppliers',
    changes: [
      {
        emoji: '\uD83D\uDCF8',
        what: 'Photograph visiting cards and they become supplier records',
        eli5: 'At an exhibition you come back with a hundred cards. Instead of typing each one, you take a photo of each card. The computer reads the firm name, the person, the phone number, the GST number and the address by itself, and you just check it and press save. The reading happens on our own server, so it costs nothing per card.',
      },
      {
        emoji: '\uD83D\uDD04',
        what: 'Both sides of the card are read and combined',
        eli5: 'A card has two sides and the information is split between them \u2014 the firm and the person are usually on the front, the address and GST number on the back. The app now takes a photo of each side and joins the two together into one supplier. If the two sides disagree about something important like the GST number, it keeps one and asks you to check rather than quietly guessing.',
      },
      {
        emoji: '\uD83D\uDCBE',
        what: 'Cards lying sideways on a table are read properly',
        eli5: 'A card photographed on a wooden table, with the writing going up the picture instead of across it, used to come out as complete nonsense \u2014 the app would fill the form with rubbish like \u201cSS RSA EESSESA\u201d and show you a hundred meaningless lines to label. The app now finds the card, throws away the table, straightens it, and reads it. That same card now correctly reads \u201cSatvam Gold\u201d, with the right phone number and address.',
      },
      {
        emoji: '\uD83D\uDEE1\uFE0F',
        what: 'An unclear photo now says so, instead of inventing details',
        eli5: 'If a photo is too dark or too blurred to read, the app now tells you plainly and asks you to take it again. Before, it would guess \u2014 and a guessed firm name or phone number that looks real is far more dangerous than an empty box. For the same reason a GST number is never guessed: either it passes its own built-in check or the app leaves it blank for you.',
      },
      {
        emoji: '\u26A1',
        what: 'Photos are shrunk before they are sent',
        eli5: 'A phone photo is huge, so sending it over shop Wi-Fi is slow. Every photo the app uploads \u2014 bills, stock, ledger pages, cards \u2014 is now shrunk in the phone first, which makes uploading noticeably quicker. This also fixed a real fault: the server was refusing any photo bigger than about one megabyte, which is why uploading a card photo failed with a \u201cload error\u201d.',
      },
      {
        emoji: '\uD83D\uDCDD',
        what: 'Booth number, what they make and their rates are actually saved',
        eli5: 'When you capture a card you can note the booth number, tick what the supplier makes, and write down their quoted making charge and wastage. Those notes were being thrown away when saving, so they were never really there. They save properly now, along with the full text the camera read from the card, so nothing from the card is lost.',
      },
    ],
  },
  {
    version: 'v2.1.0',
    date: '2026-10-27',
    title: 'WhatsApp Runs From Inside the Shop',
    changes: [
      {
        emoji: '\uD83D\uDCE5',
        what: 'Your own WhatsApp counter',
        eli5: 'Chats with customers now happen inside the app, not in a rented outside dashboard. You see their words, their photos and their voice notes. Within a day of their last message you can type any reply free of charge; after that only pre-approved letters can go out, because that is WhatsApp\u2019s rule.',
      },
      {
        emoji: '\uD83D\uDCF7',
        what: 'Customer photos show up and can be downloaded',
        eli5: 'When a customer sends a picture, it now appears in the chat with a Download button. Before, the app wrote down that a photo arrived but never kept the photo itself, so it showed only the word Photo. We fixed it properly and proved it by sending a real picture through WhatsApp and getting the exact same picture back.',
      },
      {
        emoji: '\uD83C\uDFF7\uFE0F',
        what: 'Labels and notes on customers',
        eli5: 'You can stick labels on a customer like VIP, bridal or wholesale, add your own extra details, and paste in a whole list of customers at once. If the same person appears twice with the number written differently, the app recognises them as one person instead of making two.',
      },
      {
        emoji: '\uD83D\uDCC8',
        what: 'A deal board like a job-work register',
        eli5: 'A new board where each piece of business is a card with a rupee value: New, Contacted, Quoted, Negotiation, Won, Lost. Move a card with arrows and the totals for each column add up on their own, with lakh and crore formatting.',
      },
      {
        emoji: '\uD83E\uDD16',
        what: 'Errand-boy rules for messages',
        eli5: 'One rule can do several jobs in a row when someone writes a keyword: reply, stick a label on them, hand the chat to a particular staff member, or tell another system that the message came. It can never send twice, and it never touches anyone who asked to stop.',
      },
      {
        emoji: '\u26A0\uFE0F',
        what: 'A needs-attention list',
        eli5: 'A small card at the top of the WhatsApp page shows who is still waiting for a reply, which numbers refused delivery, and the reason WhatsApp gave. It is the difference between finding out early and finding out from an angry customer.',
      },
      {
        emoji: '\uD83C\uDF8A',
        what: 'Festival greetings kept ready',
        eli5: 'Seventeen upcoming festivals with a Gujarati and an English greeting already written, including Diwali on 8 November and Chhath on 15 November. One click puts the greeting into the editor, and nothing is sent until you press send.',
      },
      {
        emoji: '\uD83D\uDD11',
        what: 'Secret keys for your own tools',
        eli5: 'If you want another program of yours to read the WhatsApp data, you can now issue it a secret key. The key is shown once, can be cancelled at any time, and can only read, never send.',
      },
      {
        emoji: '\uD83D\uDCCA',
        what: 'This week, in one line',
        eli5: 'A strip at the top of the WhatsApp page shows how many messages went out and came in over the last seven days, how long you usually take to reply, how much is in the deal board, and a short activity list of recent events.',
      },
    ],
  },
  {
    version: 'v2.2.0',
    date: '2026-10-27',
    title: 'Customers, Ledger and a Steadier App',
    changes: [
      {
        emoji: '👥',
        what: 'The customer book now reviews duplicates before merging',
        eli5: 'The customer book now spots the same person written twice, shows families and households together, and asks you to confirm before joining two records. Like a shop address book that says “these two look like the same person” instead of quietly merging them.',
      },
      {
        emoji: '💰',
        what: 'A whole family’s money in one place',
        eli5: 'You can now see the money and gold owed by a family together, not just one person at a time. A father, mother and son are treated as one household when you want the full picture, while each bill stays tied to the right person.',
      },
      {
        emoji: '📊',
        what: 'A health card and saved groups for customers',
        eli5: 'A small scorecard tells you how complete your customer list is. You can also save a group of customers, like “bridal” or “wholesale”, and reuse it for later messages instead of picking people again.',
      },
      {
        emoji: '🎂',
        what: 'Birthdays, anniversaries and a customer timeline',
        eli5: 'Important dates now sit on the customer’s timeline, so staff can see when to call or wish them. The timeline also gathers their bills, notes and recent activity in one place.',
      },
      {
        emoji: '📄',
        what: 'Supplier Ledger 2.0',
        eli5: 'Goods coming in sit on the left, settlements going out sit on the right, and a balance bridge ties the two together. It is the same ledger you know, laid out like a shop khata instead of a long list.',
      },
      {
        emoji: '🔑',
        what: 'A second door for supplier approvals',
        eli5: 'A supplier settlement can now be approved from the supplier ledger as well as the old approvals page. One decision, two doors, and the books stay in step.',
      },
      {
        emoji: '💬',
        what: 'WhatsApp got deeper and more honest',
        eli5: 'Saved audiences, automations, stored photos and voice notes, festival greetings, a guard against duplicate template names, and a quota note that tells you the real limit instead of a made-up one.',
      },
      {
        emoji: '🧭',
        what: 'No more trapped pages',
        eli5: 'The remaining pages now show the sidebar on desktop and the bottom bar on mobile, so staff can move around without using the browser back button.',
      },
      {
        emoji: '📷',
        what: 'Photos stop going blank',
        eli5: 'Invoice and stock photos now fall back to a live image instead of an empty box. A sold tag keeps a photo the browser can actually load, older photo links and supplier-tag photos are recognised, and the image endpoint accepts the old full-URL form.',
      },
      {
        emoji: '🧹',
        what: 'A steadier app underneath',
        eli5: 'We removed a double bottom bar, fixed spacing, and stopped the ledger skeleton from repainting again and again. The full test suite is green, so the shop floor should feel calmer.',
      },
      {
        emoji: '🩺',
        what: 'The admin health screen tells the truth about backups',
        eli5: 'The old screen always showed a green backup light. It now reads the real last-backup file and shows a warning when the backup is stale or failed, so a silent backup failure cannot hide behind a painted green light.',
      },
    ],
  },
  {
    version: 'v2.3.0',
    date: '2026-11-14',
    title: 'One Rate Book, Faster Bills, Honest Counters',
    changes: [
      {
        emoji: '🏷️',
        what: 'One place for every rate list',
        eli5: 'The shop quotes different prices to WhatsApp, the website and the billing counter. Now the owner sets all three lists on one card on the Gold Rates page, like one master price board instead of three sticky notes that disagree.',
      },
      {
        emoji: '🧾',
        what: 'Bills use the billing rate list automatically',
        eli5: 'The billing screen picks its gold rate from the billing list on its own, so nobody has to remember which rate source to switch on.',
      },
      {
        emoji: '💳',
        what: 'Card payments show on the bill the same day',
        eli5: 'Before, a card payment froze the bill until the money actually reached the bank the next day. Now the bill can show the payment as soon as Cashfree says it is paid, so the customer leaves with a correct receipt.',
      },
      {
        emoji: '🔢',
        what: 'The invoice number counter tells the truth',
        eli5: 'Cancelled bills still hold their numbers, like a torn page still uses a page number. Repair and Reset now count those too, and if you ask for a used number the app tells you the next free one instead of silently skipping ahead.',
      },
      {
        emoji: '💬',
        what: 'A new WhatsApp lane, tested before switching',
        eli5: 'Review requests and payment notices can travel through WACRM instead of AiSensy. The switch stays off until the new templates pass their test, so nothing changes for customers yet.',
      },
      {
        emoji: '🥇',
        what: 'Challans support unrefined gold',
        eli5: 'Rough gold that has not been purified can now go out to the refinery on a challan with the right tax code (HSN 7108), so the paperwork matches what actually moves.',
      },
      {
        emoji: '🚫',
        what: 'No more pretend 999 gold rate',
        eli5: 'The app stopped quoting a 999 purity rate it did not really have. Asking for it now gets a clear "not available" instead of a made-up number.',
      },
    ],
  },
  {
    version: 'v2.4.0',
    date: '2026-11-14',
    title: 'One House Style — Every Room in the Same Palace',
    changes: [
      {
        emoji: '🎨',
        what: 'The whole app now wears the Command Center colours',
        eli5: 'Before, every page was painted by a different painter — some blue, some grey, some purple. Now every room of the shop uses the same wine, gold and cream colours as the main counter, so it feels like one palace instead of a street of mismatched shops.',
      },
      {
        emoji: '🃏',
        what: 'One card design everywhere',
        eli5: 'Every information card — bills, orders, stock, customers — now has the same soft rounded corners, the same thin gold-tinted border and the same gentle shadow. Like all the shop\'s signboards being made by one craftsman.',
      },
      {
        emoji: '🌙',
        what: 'Night mode works on every screen, including Billing',
        eli5: 'The dark theme used to stop at some doors — the billing counter stayed bright white at night. Now every screen dims to the same warm lamp-light colours, and the choice is remembered everywhere.',
      },
      {
        emoji: '🛠️',
        what: 'Dashboard and Billing open again',
        eli5: 'A missing part made two important screens show an error page on the live app. The part is back in place, so the Dashboard and the billing counter open normally again.',
      },
      {
        emoji: '📋',
        what: 'Orders page opens again',
        eli5: 'The Orders list crashed the moment even one order appeared, because a small label looked for information it was never given. Fixed — the list opens and each order expands to show its details.',
      },
      {
        emoji: '📊',
        what: 'Order Reports show real numbers again',
        eli5: 'The reports page asked the server for 500 orders in one gulp, but the server only hands out 100 at a time and refused the whole request. Now it politely asks in batches, so the reports fill up instead of showing an error.',
      },
      {
        emoji: '📚',
        what: 'Supplier lists are complete',
        eli5: 'A few pages could only ever see the first 100 suppliers, like a phone book with the last pages glued shut. They now turn every page, so analytics and other tools see every supplier.',
      },
      {
        emoji: '✒️',
        what: 'Elegant headings on every page',
        eli5: 'Page titles now use the same graceful serif lettering as the main counter — like every room\'s nameplate being engraved by the same hand.',
      },
      {
        emoji: '🔔',
        what: 'Pop-up messages match the night theme',
        eli5: 'Small alert messages used to flash bright white even in night mode, like a torch in a dark room. They now glow in the same warm dark colours as everything else.',
      },
    ],
  },
  {
    version: 'v2.5.0',
    date: '2026-11-14',
    title: 'Every Wire Connected — The Whole Shop Talks to the Ledger',
    changes: [
      {
        emoji: '📡',
        what: 'RFID stock tally, start to finish',
        eli5: 'Press Start, walk the trays scanning every piece, and the app tells you instantly what is present, what is missing and what showed up that should not be there. Finish with one tap and download the count sheet — like a roll-call for every ornament in the shop.',
      },
      {
        emoji: '🏷️',
        what: 'Hallmarking queue and one-tap labels',
        eli5: 'The dispatch screen now lists every piece still waiting for hallmarking, and the stock list can print a barcode label or send a HUID to the manager without leaving the page.',
      },
      {
        emoji: '💰',
        what: 'Payments today, right on the orders dashboard',
        eli5: 'A live strip shows how much money came in today and how — cash, UPI or card. Type a receipt number or order number and jump straight to it, like asking the counter boy to pull one bill from the drawer.',
      },
      {
        emoji: '📊',
        what: 'Real sales reports and pending collections',
        eli5: 'Order Reports now shows sales by status, purity and item type, your best customers, and exactly who still owes money — no more blank cards.',
      },
      {
        emoji: '🧑‍🎨',
        what: 'Karigar activity report',
        eli5: 'Pick a karigar and a time window, and see all the gold and cash that moved between you — like a mini passbook for each craftsman.',
      },
      {
        emoji: '🔔',
        what: 'Reminders you can mark sent yourself',
        eli5: 'If you reminded a customer on your own phone, tap Mark sent and the app remembers. Failed reminders now have their own red badge and filter so nothing slips through.',
      },
      {
        emoji: '🩺',
        what: 'Health pulses on Dashboard, Admin and Cash Book',
        eli5: 'Small live meters show the shop\'s heartbeat — pending approvals, today\'s collections, backup freshness — so the owner sees trouble before it becomes trouble.',
      },
      {
        emoji: '🛠️',
        what: 'Maintenance corner in Admin',
        eli5: 'Re-value gold balances at today\'s rate, clean old voucher images and expired logins, and run a data-integrity check — the shop\'s toolbox, all in one drawer.',
      },
      {
        emoji: '🔑',
        what: 'Change your password from Settings',
        eli5: 'A proper card with strength hints. Other devices sign out automatically after a change, like changing the shop lock and giving out only the new key.',
      },
      {
        emoji: '🖼️',
        what: 'Duplicate photo detective',
        eli5: 'Paste any image link and the app checks if the same photo was uploaded twice — so the photo store stays lean, like not keeping two copies of the same receipt.',
      },
      {
        emoji: '🧾',
        what: 'E-invoice shows who is really selling',
        eli5: 'Before generating an e-invoice you now see the registered seller name, GSTIN and address — so the bill always goes out in the right firm\'s name.',
      },
      {
        emoji: '🌙',
        what: 'Night mode and colours finished everywhere',
        eli5: 'The last few bright spots — info messages, the hallmark queue, tally screens — now wear the same warm lamp-light colours at night and the same wine-and-gold by day.',
      },
      {
        emoji: '🧯',
        what: 'Users page crash fixed',
        eli5: 'The Users & Access page could show an error wall if the sessions list arrived in an unexpected shape. It now shrugs that off and opens normally.',
      },
      {
        emoji: '🔕',
        what: 'Notification chimes can ring again',
        eli5: 'The shop\'s security guard (which decides what the app may load) was quietly blocking the little bell sound. The guard now allows the built-in chime, so alerts can ding like before.',
      },
      {
        emoji: '🏷️',
        what: 'The version badge tells the truth',
        eli5: 'The little version number at the bottom of the menu was stuck on an old release. It now reads itself from the What\'s New list, so it always shows the release you are actually using.',
      },
    ],
  },
  {
    version: 'v2.6.2',
    date: '2026-11-17',
    title: 'You Can Sign Off Your Own Request — Staff Still Needs a Second Pair of Eyes',
    changes: [
      {
        emoji: '👑',
        what: 'The owner account can approve a request it submitted itself',
        eli5: 'If you raise a weight change or a settlement yourself, you can now approve it straight away instead of waiting for another admin. That was the block you hit on Kishankumar\'s weight change. Every owner self-approval is stamped in the audit log.',
      },
      {
        emoji: '👥',
        what: 'Every other admin still needs a second admin',
        eli5: 'Nikesh and any other admin still cannot approve their own request — that rule is unchanged, so one person can never slip a document past the books alone.',
      },
    ],
  },
  {
    version: 'v2.6.1',
    date: '2026-11-17',
    title: 'Approvals Opens Again — One Waiting Request No Longer Breaks the Queue',
    changes: [
      {
        emoji: '🛠️',
        what: 'The approvals queue loads while a weight change is waiting',
        eli5: 'A single pending weight-change request made the whole approvals page show "Network Error" for everyone, because the page only recognised the older request types. It now knows this one too, so the queue opens and lists it like any other request.',
      },
      {
        emoji: '🧹',
        what: 'The review panel stops showing technical codes',
        eli5: 'A weight-change review used to print an internal fingerprint code and an empty note. It now shows only what matters: the tag, the stock weight, the billed weight, the grams saved, and the customer.',
      },
      {
        emoji: '🔁',
        what: 'A failed approvals load tells you what to do',
        eli5: 'Instead of "Network Error" you get a plain sentence explaining that the server did not answer and a Try again button, so nobody is left guessing.',
      },
    ],
  },
  {
    version: 'v2.6.0',
    date: '2026-11-17',
    title: 'Hook Cut Off? Your Admin Approves the Weight — The Bill Finishes Itself',
    changes: [
      {
        emoji: '✂️',
        what: 'Ask for a weight change on the bill, with the reason',
        eli5: 'When a piece is altered after it was weighed — gold hook cut off, length changed, pech removed — the bill can no longer match the stock tag and used to stop with a plain "net weight does not match inventory". Now the bill asks one clear question: why did the weight change? Pick the reason, add a note, and it goes to your admin.',
      },
      {
        emoji: '✅',
        what: 'One approval finishes the bill and keeps both weights',
        eli5: 'Your admin sees the tag, the stock weight, the bill weight and the grams saved. Approving it sets the tag to the real weight, marks it sold, keeps the original weight beside it forever, records the reason and who approved, and gives the bill its number automatically — no separate finalize step.',
      },
      {
        emoji: '⚖️',
        what: 'Stock shows "was 11.840g" next to the billed weight',
        eli5: 'The stock row now reads the billed weight and, right beside it, the original scale weight with the approved reason, so a lighter piece is never a mystery later.',
      },
      {
        emoji: '📱',
        what: 'The approvals queue works on a phone',
        eli5: 'The queue and the review panel now have tabs on mobile. Before, both columns were hidden on a phone and the approvals page looked empty.',
      },
    ],
  },
  {
    version: 'v2.5.3',
    date: '2026-11-17',
    title: 'Set Status Works Again — One Small Wire, Reconnected',
    changes: [
      {
        emoji: '🏷️',
        what: 'The Set status dropdown on Stock Items actually changes the status',
        eli5: 'Picking a new status like In Stock used to fail every single time with a plain "Status change failed" — the app was handing the note to the wrong window. Now the note goes to the right window, the status really changes, and a piece waiting for hallmark can be cleared for sale straight from the list.',
      },
      {
        emoji: '🗣️',
        what: 'When a status change is refused, you hear the real reason',
        eli5: 'If the server says no — like only an admin can mark melted stock — the message now tells you exactly that, instead of a vague "failed". And the dropdown snaps back to the true status so it never lies about what the piece is.',
      },
    ],
  },
  {
    version: 'v2.5.2',
    date: '2026-11-16',
    title: 'Take Money, Get the Receipt — Every Jama Comes with a Photo',
    changes: [
      {
        emoji: '📸',
        what: 'Take money on any due bill and get a receipt photo',
        eli5: 'When a customer pays part of a bill, tap Take Money, enter how much came in, and the app makes a beautiful receipt picture — which bill it was, how much was jama, and how much is still left. Share it straight to WhatsApp or save it, just like the installment plan receipts.',
      },
      {
        emoji: '✅',
        what: 'The photo says FULLY PAID when the bill is done',
        eli5: 'If the payment finishes the whole bill, the receipt proudly shows FULLY PAID in green instead of a leftover amount — like stamping the ledger page closed.',
      },
      {
        emoji: '📒',
        what: 'Udhaar collections get receipts too',
        eli5: 'The Udhaar / Outstanding list now uses the same Take Money window, so collecting money there also hands you the receipt photo. One way of taking money everywhere in the shop.',
      },
      {
        emoji: '✒️',
        what: 'Amount in words reads cleanly',
        eli5: 'Receipt photos used to say "Rupees: Five Thousand Rupees Only" — the word Rupees twice. Now it reads simply "Five Thousand Rupees Only", on both bill receipts and installment receipts.',
      },
    ],
  },
  {
    version: 'v2.5.1',
    date: '2026-11-14',
    title: 'The Click-Through Release — Every Button Opened, Every Pop-up Fixed',
    changes: [
      {
        emoji: '📱',
        what: 'Pop-ups never hide behind the bottom menu',
        eli5: 'On a phone, forms like New Customer used to slide under the bottom menu bar, so the Save button was trapped behind it. Every pop-up in the whole shop — customers, stock, advances, challans, settings, all of them — now opens on top of the menu, like a sheet of paper laid over the counter instead of tucked under it.',
      },
      {
        emoji: '🧾',
        what: 'Billing pop-ups stay put while the list refreshes',
        eli5: 'Opening an invoice and tapping around could make the whole list blink and throw you back to the top. The list now stays quietly in place while it refreshes, and every invoice pop-up opens above the phone menu.',
      },
      {
        emoji: '🏠',
        what: 'Main Dashboard is one tap away',
        eli5: 'The bottom menu on phones now has a Main Dashboard button, and the side menu lists it too — like putting the front door back on the map.',
      },
      {
        emoji: '🔔',
        what: 'Alert messages always land on top',
        eli5: 'The little success and error notes used to sometimes appear behind a form, so you could not tell if your save worked. They now always float above everything, like a sticky note placed on the very top of the pile.',
      },
      {
        emoji: '🌗',
        what: 'Buttons and chips readable in night mode',
        eli5: 'Some Cancel and Close buttons were tan-on-brown — nearly invisible at night — and a few selected chips were white-on-cream by day. They now wear proper contrast in both themes, like ink on the right paper.',
      },
      {
        emoji: '✒️',
        what: 'One lettering style, everywhere',
        eli5: 'A few pages were asking for fancy fonts the app never carried, so headings silently fell back to plain type. Every display number and heading now uses the same loaded serif — one handwriting across the whole shop.',
      },
      {
        emoji: '📋',
        what: 'A tidier activity feed on the Dashboard',
        eli5: 'The recent-activity list and the approvals box now match the house style — compact rows, warm colours, real timestamps — instead of looking like notes from a different notebook.',
      },
      {
        emoji: '⚖️',
        what: 'Gold reconciliation asks before it guesses',
        eli5: 'The new-period screen used to ask the server for a preview before you had picked an invoice or date, and the server would scold it with an error. It now waits until you have actually chosen something — like weighing only after the gold is on the scale.',
      },
      {
        emoji: '🛡️',
        what: 'Every confirm box introduces itself',
        eli5: 'Screen readers need every confirmation pop-up to announce its question. Any confirm box missing a title now says "Are you sure?" instead of staying silent — and the question and its details are now properly wired to the pop-up itself, so the announcement is always right.',
      },
    ],
  },
  {
    version: 'v2.6.3',
    date: '2026-11-17',
    title: 'Print Works on the iPhone — and the Invoice Fits the Phone',
    changes: [
      {
        emoji: '🖨️',
        what: 'Print / Save PDF works in the iPhone home-screen app',
        eli5: 'Newer iPhones quietly ignore the app\'s print command when the app was added to the home screen, so the button looked dead for some staff and worked for others. The button now prepares the very same bill as a PDF and opens the iPhone share sheet, where Print and Save to Files both live. Desktop keeps the normal print window.',
      },
      {
        emoji: '📤',
        what: 'Share PDF keeps working when the iPhone refuses a file share',
        eli5: 'Some iPhones will not hand a PDF to the share sheet from a home-screen app. The button now saves the PDF instead of stopping with a message, and if the bill is still being prepared it asks for one more tap rather than opening a sheet the phone will ignore.',
      },
      {
        emoji: '🌗',
        what: 'A bill prints on white paper, never black',
        eli5: 'If the phone was in night mode, printing the page could hand the printer a dark screen. Every iPhone print now uses the pre-rendered PDF, which is always paper-white, from both Safari and the home-screen app; desktop keeps the normal print window.',
      },
      {
        emoji: '📱',
        what: 'The bill fits the phone screen',
        eli5: 'An A4 bill is three times wider than a phone, so staff had to drag sideways to read it. The page now shrinks to the phone width on screen, and still prints at full A4 size.',
      },
      {
        emoji: '🧭',
        what: 'The Dashboard button goes where it says',
        eli5: 'For staff, the Dashboard tab only bounced back to the same staff screen, so tapping it looked like nothing happened. The phone menu for staff now reads Home, Invoices, POS, Customers and Menu — every tab opens a real screen. The old Main Dashboard link is gone from the side menu too.',
      },
      {
        emoji: '🪟',
        what: 'A calmer staff home',
        eli5: 'The four loud coloured boxes at the top are now quiet cards with one wine-coloured New Invoice button, so the screen reads like a ledger instead of a traffic light. Counts stay big and easy to tap.',
      },
      {
        emoji: '🧾',
        what: 'Ghat and Less columns line up with their headings',
        eli5: 'On bills with ghat or less-weight, the printed PDF could shift every number one column to the left, so rate sat under labour. The columns now land under their own headings, and the subtotal includes ghat like the screen does.',
      },
    ],
  },
  {
    version: 'v2.7.0',
    date: '2026-11-20',
    title: 'Every HUID Now Checked Against BIS Itself',
    changes: [
      {
        emoji: '🛡️',
        what: 'Verify with BIS on every HUID entry',
        eli5: 'A HUID is like a jewellery Aadhaar number. Before, we only wrote the number down and hoped it was right. Now one tap asks the government registry itself: is this number real, whose is it, how heavy is it? The answer fills the form for you.',
      },
      {
        emoji: '✅',
        what: 'A BIS badge on every ledger row',
        eli5: 'Each HUID in the Manager now wears a small shield: green means BIS confirms it, amber means our weight or purity differs from BIS, red means BIS has never heard of that number. No more guessing which entries to trust.',
      },
      {
        emoji: '⚖️',
        what: 'Automatic mismatch detection',
        eli5: 'If our book says 5 grams but BIS says 2.6 grams, the ERP points at the difference itself — purity, weight, date and centre are all compared. Like a teacher marking the wrong answers in red so you fix them before the exam.',
      },
      {
        emoji: '⚡',
        what: 'Verify all with one button',
        eli5: 'Admins can check the whole HUID ledger against BIS in one go — the ERP queues them politely (25 at a time) so the government server is never hammered. Every night it quietly re-checks the oldest ones too.',
      },
      {
        emoji: '🚨',
        what: 'Sold or melted jewellery gets flagged',
        eli5: 'BIS knows when a piece was already sold or melted. If such a piece is still sitting in our stock — or someone tries to sell it back to us — a red alert appears at the top of the HUID Manager. This is the guard against buying back the same jewellery twice.',
      },
      {
        emoji: '📸',
        what: 'See the actual BIS article photos',
        eli5: 'For newer pieces, BIS keeps photos of the jewellery and the stamped mark. Open any verified HUID and the photos appear right inside the ERP, so you can compare the piece in your hand with the piece in the registry.',
      },
      {
        emoji: '📦',
        what: 'BIS check on any stock tag',
        eli5: 'On the stock list, tags with HUIDs get a shield button. One tap checks every piece on that tag against BIS — perfect before a big sale, an audit, or taking a piece back from a customer.',
      },
      {
        emoji: '🔁',
        what: 'BIS precheck when hallmark stock returns',
        eli5: 'When jewellery comes back from the hallmarking centre, a new Check with BIS button tests the returned codes before you save them. Fresh codes may take days to appear in BIS, so it warns but never blocks — a helpful second pair of eyes, not a gate.',
      },
    ],
  },
  {
    version: 'v2.8.0',
    date: '2026-11-21',
    title: 'BIS Check Comes to the Billing Counter',
    changes: [
      {
        emoji: '🛡️',
        what: 'A BIS shield on every bill item',
        eli5: 'While making a bill, each item with a HUID now wears a small shield next to the code: green means BIS confirms it, amber means our details differ from BIS, red means trouble. You see it right on the bill, no extra page to open.',
      },
      {
        emoji: '🔎',
        what: 'Check with BIS inside the item editor',
        eli5: 'Typing a HUID into an item? A Check with BIS button sits right beside the box. One tap asks the government registry and shows the answer under the field — like checking an Aadhaar number before writing it in the register.',
      },
      {
        emoji: '🚨',
        what: 'A warning before selling an already-sold piece',
        eli5: 'If BIS says a piece on the bill was already sold or melted, finalizing asks "this may be a duplicate sale — continue anyway?". You can still proceed with one tap; the ERP warns, it never blocks your customer at the counter.',
      },
      {
        emoji: '⚡',
        what: 'Unchecked codes are checked at finalize',
        eli5: 'If you forget to check a HUID, the ERP quietly checks it for you when you finalize (up to 10 codes, politely spaced). If everything is fine, the bill goes through without a single extra tap.',
      },
      {
        emoji: '👀',
        what: 'Tap any shield for the full BIS story',
        eli5: 'Tapping a shield opens a small card with what BIS knows: product, purity, weight, hallmark date, jeweller and centre — plus exactly what differs from our book, if anything. A Recheck button asks BIS again on the spot.',
      },
      {
        emoji: '🧑‍💼',
        what: 'Works for billing staff, not just admins',
        eli5: 'Before, only HUID-module users could check with BIS. Now anyone who can make a bill can use these shields — the checks run through the billing door, so no extra permissions are needed.',
      },
    ],
  },
  {
    version: 'v2.9.0',
    date: '2026-11-21',
    title: 'Pendant Sets, Phone-Friendly Popups, Calmer Shields',
    changes: [
      {
        emoji: '📿',
        what: 'More than one HUID on a single bill item',
        eli5: 'A pendant set or a tops pair is one item but two pieces, so it has two HUID codes. Before, the box only let you type one. Now type both separated by a comma — each code gets its own shield and its own BIS check, even when quantity is 1.',
      },
      {
        emoji: '📱',
        what: 'Popups behave on the phone app',
        eli5: 'On the phone, BIS cards used to hide behind the bottom menu bar and the page could scroll underneath them. Now every popup floats above everything, locks the page behind it, slides up from the bottom like a proper phone sheet, and closes with a tap outside or the back gesture.',
      },
      {
        emoji: '🧾',
        what: 'The sold-piece warning is a proper card, not a browser box',
        eli5: 'The "BIS says this was already sold" question used to be the phone browser\'s plain grey box, which some phones quietly ignore. Now it is a clear in-app card with the flagged codes, a Review details button and a Bill anyway button — impossible to miss, still never blocks the sale.',
      },
      {
        emoji: '🔍',
        what: 'Mismatch details in plain words',
        eli5: 'Instead of computer words like "weight_grams: ours 2.5 vs BIS 2.673", the card now says "Weight (g): ours 2.5 vs BIS 2.673" — the same facts, written the way you would read them aloud at the counter.',
      },
      {
        emoji: '🎨',
        what: 'Calmer, cleaner BIS shields',
        eli5: 'The red shields used to blink forever like a Diwali light. Now they sit still and steady — red still means trouble, but your eye is not pulled away from the customer. Small icons replace the ⚠ ✓ ✗ symbols so everything looks like one family.',
      },
      {
        emoji: '🏷️',
        what: 'Old-style set tags work with BIS checks too',
        eli5: 'Some older stock tags keep their two codes written together in one line instead of separate slots. The BIS check now understands that old style too, so no set is left out just because its tag was made earlier.',
      },
    ],
  },
  {
    version: 'v2.9.1',
    date: '2026-11-21',
    title: 'HUID Bookkeeping Clean-Up',
    changes: [
      {
        emoji: '📅',
        what: '57 hallmark dates corrected to match BIS',
        eli5: 'When we typed hallmark dates into stock, 57 of them had small mistakes, like writing 08-08 instead of 12-08, or the wrong year. We checked every one against the government BIS record and fixed our book to match. The amber "date mismatch" badges on those pieces are now gone. Every change is logged, and a full backup was taken first.',
      },
      {
        emoji: '🔎',
        what: 'Borrowed HUIDs traced: 15 pieces need new hallmarks',
        eli5: 'Sometimes a customer needed a bill fast for a piece with no HUID, so a code from another piece in stock was written on the bill. We found all 15 such pieces. Each stock tag now has a note saying which code was borrowed and onto which bill, so when you send them for fresh hallmarking you know exactly why. The old bills were not touched.',
      },
      {
        emoji: '🧪',
        what: 'Test tag 14001 cleaned up (the code is real)',
        eli5: 'Tag 14001 was only a practice tag, never real stock; it was already deleted. But the HUID used on it (5C4BZ2) is a REAL government code belonging to some other jewel (a set with earrings). The register note now says: find that real piece before using this code, so it does not get lost.',
      },
      {
        emoji: '✒️',
        what: 'Pendal 15133 now carries its own code',
        eli5: 'You checked the stamp: the pendal on tag 15133 is K45AW4, not the butti code GCBQFK that was typed by mistake. We corrected the tag, so set 15132 keeps all three of its codes cleanly. One thing to watch: BIS does not know K45AW4 yet. Either one letter on the stamp is a lookalike (like S vs 5), or the hallmark is so new BIS has not synced it. The nightly check keeps trying automatically.',
      },
      {
        emoji: '📋',
        what: 'Physical check lists ready',
        eli5: 'Two lists are waiting for hands-on checks: 12 barcodes whose codes BIS does not recognise (read the stamp with a loupe, probably a typing slip like 0 vs O), and 5 codes typed onto two different tags (for example GCBQFK belongs to the 1.1 g butti in set 15132, so pendal 15133 likely has the wrong code). Both lists with tag numbers are in the round-3 report.',
      },
    ],
  },
  {
    version: 'v2.10.0',
    date: '2026-11-22',
    title: 'BIS Checks Itself While You Add Stock',
    changes: [
      {
        emoji: '🛡️',
        what: 'HUID codes check themselves against BIS as you type',
        eli5: 'The moment you finish typing a 6-letter hallmark code while adding stock, the ERP quietly asks the government BIS register about it. A green shield means the code is real; a red one means BIS does not know it or says the piece was already sold. This works everywhere you add stock: one item, a whole batch, and the old-stock import review.',
      },
      {
        emoji: '✍️',
        what: 'Weight, date, centre and category fill themselves in',
        eli5: 'When BIS knows the piece, its certificate weight, hallmark date, hallmarking centre and product name are copied into the form for you, like someone reading the certificate over your shoulder. If the certificate purity differs from what you picked, the form corrects itself and tells you. Your own typed values are never erased by missing BIS data.',
      },
      {
        emoji: '💾',
        what: 'Every check is saved automatically',
        eli5: 'You do not press a save button for the BIS check. Each lookup is written into the HUID verification book straight away with who checked it and when, and remembered for a day so the same code is not asked twice. The shield stays on the piece even if you close the page and come back to a saved draft.',
      },
      {
        emoji: '🏛️',
        what: 'Centre names recognised the way the shop says them',
        eli5: 'BIS writes centre names its own way. Now "Shree" or "Shreeji" both fill in SHREEJI, "VAB" or "Padmani" both fill in VAB, and any other centre shows as Other. Codes checked earlier under the old naming are corrected automatically the next time they appear, without asking BIS again.',
      },
      {
        emoji: '🔎',
        what: 'Differences shown in plain words, never a block',
        eli5: 'If our weight or date disagrees with the certificate, a small amber line says exactly what differs, like "Weight (g): ours 2.5 vs BIS 2.673". If BIS says Sold or Melted, a red warning asks you to double-check. Nothing stops you from saving; the final call stays with you. Tap the shield any time to recheck with BIS live.',
      },
      {
        emoji: 'ℹ️',
        what: 'A Details button shows the whole BIS certificate',
        eli5: 'Every piece with a HUID now has a small gold Details button next to the shield. Tap it to see everything BIS recorded: the jeweller and their licence number, the shop outlet, the hallmarking centre, the job number, the photos, and the exact weight and date. It opens the saved copy instantly without asking BIS again, and a Recheck button inside asks BIS fresh whenever you want.',
      },
    ],
  },
  {
    version: 'v2.10.1',
    date: '2026-11-22',
    title: 'Big Phone Photos Just Work',
    changes: [
      {
        emoji: '📸',
        what: 'No more "photo too large" from new phones',
        eli5: 'New phones like the S25 Ultra take huge, beautiful photos, sometimes bigger than 10 MB. The ERP used to refuse them before even trying. Now it shrinks the photo first (like folding a big map into your pocket) and only then checks the size. The picture stays sharp enough to read hallmark stamps, but uploads fast even on shop Wi-Fi.',
      },
      {
        emoji: '🧰',
        what: 'Fixed everywhere photos go in',
        eli5: 'The same fix applies to every photo button: stock photos, bill item photos, the POS counter, settlement vouchers, and the order-form scanner. Take the photo, and the ERP handles the rest. You only see an error if a photo is somehow still enormous after shrinking, with a hint to retake it at a lower camera setting.',
      },
    ],
  },
  {
    version: 'v2.10.2',
    date: '2026-11-22',
    title: 'Every HUID Gets Its Weight Verified, Not Just Its Code',
    changes: [
      {
        emoji: '⚖️',
        what: 'Weights recovered from your BIS delivery vouchers',
        eli5: 'BIS Care tells us a hallmark code is real but often does not say the weight, so a tag like RN 15173 was verified without ever checking grams. But the weight IS written on the delivery voucher your jeweller got from the hallmarking centre. The ERP can now log in to the BIS Manak portal itself (it reads the captcha), open the right voucher for each piece, and copy the exact certified weight into the verification book.',
      },
      {
        emoji: '🕰️',
        what: 'Old, current and future pieces all covered',
        eli5: 'Future pieces: every new BIS check that comes back without a weight immediately tries the voucher. Current pieces: re-opening a saved check quietly fills in the missing weight without asking BIS again. Old pieces: an admin button in HUID Manager recovers weights in batches (up to 200 at a time), a nightly job keeps sweeping 30 more, and a Sync button pulls the last 15 days of vouchers for any codes the shop already knows. About 940 old codes were waiting for this.',
      },
      {
        emoji: '✅',
        what: 'The weight is actually compared with your tag',
        eli5: 'Once the voucher weight is in, the ERP checks it against the weight on your stock piece, just like it already checks BIS Care weights. A green tick says "Weight matches"; an amber line says exactly what differs, like ours 4.5 g vs voucher 4.0 g. The weight shows a small "from delivery voucher" note so you know where it came from. As always it only warns, never blocks saving.',
      },
      {
        emoji: '🔐',
        what: 'A BIS Portal card for the admin',
        eli5: 'In HUID Manager, admins see a new BIS Portal card: enter the Manak portal username and password once (stored encrypted, never shown again), see whether the connection works and how many weights are still missing, then press Recover old weights or Sync recent vouchers. If the portal is down or the login expires, the ERP just says so and keeps working normally; it retries later by itself.',
      },
    ],
  },
  {
    version: 'v2.10.3',
    date: '2026-11-22',
    title: 'BIS Portal Login Fixed: Weights Are Really Flowing Now',
    changes: [
      {
        emoji: '🤖',
        what: 'The captcha reader actually works now',
        eli5: 'The ERP reads the Manak portal captcha with AI, but it was asking the wrong way ("analyse this jewellery photo") so the AI got confused, refused, or answered in essay form. It now simply asks "read the blue characters" and accepts 5 or 6 letter answers. Tested against the real portal: it logged in on the first try and pulled 10 real voucher weights, like 2.13 g and 20.84 g, straight into the verification book.',
      },
      {
        emoji: '🔁',
        what: 'Recover weights button no longer says Network Error',
        eli5: 'Recovering 200 weights at once took longer than the internet gatekeeper allowed, so the browser gave up with "Network Error" even though work was happening. The button now works in small bites of 40, shows progress, and the gatekeeper waits longer too. You press it once and it quietly finishes the whole queue.',
      },
      {
        emoji: '⏱️',
        what: 'If the portal was down, we retry in an hour, not a week',
        eli5: 'Before, if the BIS portal login failed while you were importing old stock, that piece got parked for 7 days before trying again. That is why import-old-stock verified codes but showed no weight. Now a failed visit is retried after just one hour (and on your next check), while a piece truly not on any voucher still waits 7 days so we do not pester the portal.',
      },
    ],
  },
  {
    version: 'v2.11.0',
    date: '2026-11-22',
    title: 'Security Overhaul: Real IPs, New Locks, Human Check on Tracking',
    changes: [
      {
        emoji: '🚪',
        what: 'The ERP now sees who is really knocking',
        eli5: 'Every visitor passes through two doormen (Cloudflare and nginx) before reaching the ERP, and the ERP only ever saw the doorman\u2019s face, so all 1,241 requests in the log looked like they came from one person. That meant one loud visitor could use up the whole "30 requests per minute" allowance for everybody. Now the doorman writes the visitor\u2019s real address on a slip (X-Real-IP), and the ERP reads it, but only when the slip comes from its own doormen, never from a stranger. Limits, login records and audit logs now count each visitor separately.',
      },
      {
        emoji: '🧱',
        what: 'Old padlocks swapped for new ones',
        eli5: 'The software building blocks the ERP stands on had known cracks that researchers published: the photo library (Pillow) had 91 published issues, the upload reader 12, and the browser\u2019s axios messenger 12. We upgraded about 25 backend blocks (photo library, upload reader, web framework, database drivers, PDF maker) and the frontend messenger, and removed an unused block (zod) entirely. Both "critical" warnings in the frontend are gone. Everything was re-tested: 1,933 backend checks and all 56 frontend checks pass, and invoice PDFs still render exactly the same.',
      },
      {
        emoji: '🧑\u200d🤝\u200d🧑',
        what: 'Order tracking gets a human check and a strict queue',
        eli5: 'The public "track my order" page had no queue limit at all, so a robot could try thousands of order-number and phone combinations to fish out customer orders. It now allows only 10 tries per minute per visitor, and delivery-confirmation links get the same 10-per-minute rule (printed QR codes keep working, no puzzle there). The tracking page can also show a Cloudflare "I am human" tick-box: it stays hidden until the admin adds the two Turnstile keys in settings, then every tracking request must pass it. No keys set means nothing changes for customers today.',
      },
      {
        emoji: '🏬',
        what: 'Search stays inside your shop, plus small padlocks',
        eli5: 'The top search bar looked through customers, suppliers and stock from ALL firms even when you were logged into one shop; now it only shows your own shop\u2019s things, like every other screen. A few small locks too: catalogue search treats what you type as plain text (a "." no longer means "any letter" to the database), the WhatsApp webhook refuses messages when its secret stamp is not configured instead of waving everyone through, uploaded photos are labelled by what they actually are (a PNG renamed .jpg is stored as a PNG), and the visitor-counting notebook now forgets old pages so it cannot grow forever.',
      },
    ],
  },
  {
    version: 'v2.12.0',
    date: '2026-11-24',
    title: 'Angel One: All Family Broking Accounts on One Screen',
    changes: [
      {
        emoji: '📈',
        what: 'A new Angel One Accounts page (admin only)',
        eli5: 'All the family\u2019s share-market accounts (Angel One / Angel Broking) now appear on one screen inside the ERP, like seeing every family member\u2019s piggy bank on one shelf. Each account shows its cash, shares held, today\u2019s profit or loss, open positions and orders, plus a combined total at the top. Find it under Finance \u2192 Angel One Accounts.',
      },
      {
        emoji: '🔑',
        what: 'Automatic login to every account, no daily OTP typing',
        eli5: 'You add each account once: client code, 4-digit PIN, and the secret code from Angel One\u2019s SmartAPI TOTP setup (plus one free API key from smartapi.angelbroking.com that works for all accounts). After that the ERP makes the 6-digit code itself and logs in on its own \u2014 before the market opens, every hour while it is open, and once at closing. Press Refresh all any time for live figures.',
      },
      {
        emoji: '🔒',
        what: 'Secrets locked away, and the ERP can never trade',
        eli5: 'Your PIN, TOTP secret and API key are locked in the ERP\u2019s safe (encrypted) the moment you save them and are never shown again, not even to you. And this screen is strictly a window, not a steering wheel: the code physically cannot place, change or cancel any order \u2014 it only looks. Only the admin can open this page.',
      },
    ],
  },
  {
    version: 'v2.13.0',
    date: '2026-11-24',
    title: 'Navrang Trade: A Family Trading Desk with an AI Manager',
    changes: [
      {
        emoji: '🖥️',
        what: 'A brand-new trading portal at /trade (admin only)',
        eli5: 'A separate full-screen room just for the family\u2019s markets \u2014 not inside the shop ERP. Dark screen like a pilot\u2019s cockpit: every Angel One account\u2019s cash and profit at the top, a Commodities tab for MCX (gold, silver, crude oil) and a Shares tab for equity, a live clock showing which market is open right now, and it refreshes itself every minute.',
      },
      {
        emoji: '🤖',
        what: 'An AI manager who watches the whole family portfolio',
        eli5: 'Like a calm family accountant who has read every account statement: ask it "where are we losing money?" or "is any account low on margin?" and it answers from the live numbers \u2014 never guesses. Every morning before the market opens and every evening after closing it writes a short briefing and sends it to your phone. It advises only \u2014 it cannot buy or sell anything, ever.',
      },
      {
        emoji: '🔔',
        what: 'Automatic alerts, day and night',
        eli5: 'A watchman checks every account every 30 minutes, 24 hours a day \u2014 including the MCX night session. If an account loses more than your loss limit, runs low on cash, uses too much margin, has a share fall too far, an order gets rejected, or a login stops working, your phone buzzes and the alert appears in the portal. You set every limit yourself in Settings, and the same alert won\u2019t nag you twice within 6 hours.',
      },
      {
        emoji: '🛰️',
        what: 'Ready for a 24x7 outside AI agent (Hermes) and world-signal feeds',
        eli5: 'The portal publishes one secure, secret-free "feed" that an outside AI helper can read \u2014 so later a tireless agent (Hermes) can watch the markets around the clock and message you on Telegram, and world signals like oil-tanker traffic near Hormuz or earthquakes near copper mines can add colour to the AI\u2019s briefings. The helper gets zero broker passwords and can never trade.',
      },
    ],
  },
  {
    version: 'v2.14.0',
    date: '2026-11-24',
    title: 'Navrang Trade: World Signals for the AI Manager (God\u2019s Eye View bridge)',
    changes: [
      {
        emoji: '\ud83c\udf0d',
        what: 'The AI manager now sees the world, not just the accounts',
        eli5: 'Every 30 minutes the watchman also checks the world outside: big earthquakes near the Chile and Peru copper mines (copper supply), fighting around the oil Gulf (crude oil), and \u2014 when the God\u2019s Eye View globe app is running \u2014 how many oil tankers are actually sailing through the Strait of Hormuz. When tensions rise, gold and silver get a "people buy safe things" note. All of it is colour for the AI\u2019s briefings, never a buy or sell instruction.',
      },
      {
        emoji: '\ud83d\udd0c',
        what: 'Works out of the box \u2014 the globe app is optional',
        eli5: 'The bridge first tries the God\u2019s Eye View app on the same machine; if it\u2019s not running, it quietly reads the same free public earthquake and conflict feeds directly, so the world view never goes dark. Nothing to configure, no keys needed for the basic feeds.',
      },
      {
        emoji: '\ud83d\udee1\ufe0f',
        what: 'Same safety rules as everything else in Trade',
        eli5: 'The world signals expire after 6 hours so stale news can\u2019t mislead the AI, the feeds are read-only public data, and if any feed is down the watchman simply skips it \u2014 your account alerts keep working exactly as before.',
      },
    ],
  },
  {
    version: 'v2.15.0',
    date: '2026-11-24',
    title: 'Navrang Trade: World Tab — your book vs the world, plus one-agent manager setup',
    changes: [
      {
        emoji: '\ud83c\udf0d',
        what: 'New World tab in /trade: your holdings vs world signals, side by side',
        eli5: 'Until now the world signals only whispered to the AI. Now you can see them yourself: a World tab shows every world signal (quakes near copper mines, Gulf tension for oil, tanker traffic) as a card, and below it a table of what the family actually holds \u2014 gold, crude, shares \u2014 with which accounts hold it, what it\u2019s worth, and which world headline touches it. Anything you hold with no world news says "No world signal" honestly instead of making something up.',
      },
      {
        emoji: '\ud83e\uddee',
        what: 'Both sides compared: MCX commodities AND shares',
        eli5: 'The compare covers the whole family book: commodities are grouped by type (all GOLDM contracts across all accounts become one "GOLDM" row) and shares are listed by name. The AI manager\u2019s rules now say: when asked to review, always cover both \u2014 join world signals to actual holdings for commodities, and judge shares from their own numbers.',
      },
      {
        emoji: '\ud83e\udd16',
        what: 'One meta-agent can now manage the whole stack \u2014 setup guides included',
        eli5: 'New step-by-step guides: pick ONE outside helper (Hermes, pi or openclaw) to watch everything 24x7 and message you, and a plain-English guide to link each family Angel One account one by one \u2014 including exactly what to fill in SmartAPI\u2019s "Add App" form. The helper still gets zero broker passwords and can never trade.',
      },
    ],
  },
  {
    version: 'v2.16.0',
    date: '2026-11-24',
    title: 'Navrang Trade: private home, sharper design, owner-chosen AI',
    changes: [
      {
        emoji: '\ud83c\udfe0',
        what: 'The trade portal now lives only at nj.zexus.co',
        eli5: 'The family trading room got a private address: nj.zexus.co/trade. If anyone opens /trade on the public jewellery website, they are quietly walked over to the private address instead \u2014 the shop\u2019s customers never see the family\u2019s markets.',
      },
      {
        emoji: '\ud83c\udfa8',
        what: 'Design polish: calmer, sharper trading desk',
        eli5: 'A designer\u2019s pass over the whole portal: removed the glow and gradient decoration, put every gap and size on one rhythm, made all money numbers line up in neat right-aligned columns, softened the heavy bold text, and added clear keyboard focus rings. Same dark night-shift feel, but everything now looks deliberate \u2014 like an instrument panel, not a template.',
      },
      {
        emoji: '\ud83e\udde0',
        what: 'The trade AI now uses the same Alibaba endpoint as jcode',
        eli5: 'The AI manager\u2019s brain now runs on the owner\u2019s Alibaba token-plan account (qwen3.7-plus) \u2014 the same one the coding assistant uses \u2014 instead of needing a separate key. Verified live before switching. If that\u2019s ever unset, it falls back to the ERP\u2019s shared AI settings.',
      },
    ],
  },
  {
    version: 'v2.17.0',
    date: '2026-11-24',
    title: 'Godview ↔ Trade: both directions live, alerts proven on your devices',
    changes: [
      {
        emoji: '\ud83d\udd01',
        what: 'The globe and the trading desk now talk both ways — deployed and verified',
        eli5: 'Before, the world map could only whisper to the trade AI. Now it is a real two-way street: the trade agent pulls live world signals from Godview every watch cycle, and the Godview Trade panel reads your real portfolio back from the ERP. Both directions were tested on the live server with real data — not a link, not a mock-up.',
      },
      {
        emoji: '\ud83d\udd14',
        what: 'Alerts actually reach you — 16 of your devices accepted a live test push',
        eli5: 'We sent a real notification through the exact pipe the AI watch uses, and every one of your 16 registered browsers/phones accepted it. The bell feed also holds the real margin and day-loss alerts the agent fired today. If a rule trips, you will hear about it.',
      },
      {
        emoji: '\ud83e\udde0',
        what: 'Fixed: the AI watch sometimes thought but said nothing',
        eli5: 'The AI does its thinking in a hidden scratchpad before it writes the answer. The scratchpad was bigger than the space we gave it, so the answer came back empty. We gave it real room to think — verified with 65 passing tests before deploying.',
      },
      {
        emoji: '\ud83d\udeaa',
        what: 'Godview gets one guarded front door (admin login required)',
        eli5: 'The globe now has a proper entrance on the private server address. Every visitor is checked against your ERP admin login first — no login, no globe. The dangerous back rooms (the agent bridge and the key panel) stay locked and are never exposed. Works today from your Tailscale-connected devices; opening it to the whole internet needs one switch flipped in the Oracle cloud firewall (port 8443).',
      },
    ],
  },
  {
    version: 'v2.18.0',
    date: '2026-11-24',
    title: 'Navrang Trade: a real memory, a Meta-style redesign, and its own address',
    changes: [
      {
        emoji: '🧠',
        what: 'The trading desk now remembers everything — the AI learns from your history',
        eli5: 'Before, the portal only knew "right now": the last snapshot replaced the previous one, so yesterday was gone. Now every 30-minute reading, every order and every executed trade is written into the database and kept for two years. The AI manager reads a daily summary of that history — family profit per day, what was bought and sold, which orders got rejected — so its advice can say "this keeps happening on MCX evenings" instead of guessing from one glance. Removing an account still erases all of its history.',
      },
      {
        emoji: '📈',
        what: 'New History tab: family trend lines, order log, and every fill',
        eli5: 'A new tab shows two small trend lines (the family\u2019s day profit and holdings value over time), the full order book with status badges, and every executed trade with time and price. You can filter to one family member. All read-only — nothing here can place a trade.',
      },
      {
        emoji: '🎨',
        what: 'The portal got a Meta-style redesign',
        eli5: 'The whole trading desk was redrawn using Meta\u2019s design language adapted to a dark trading terminal: calm deep-blue surfaces, one confident blue for primary buttons, pill-shaped tabs and chips, tidy hairline tables where every money number lines up, and bigger tap targets on phones. Same features, same data — it just looks like a designed product now, not a dashboard template.',
      },
      {
        emoji: '🏠',
        what: 'New dedicated address: trade.zexus.co',
        eli5: 'The family trading room is moving to its own front door: trade.zexus.co. Your existing nj.zexus.co link keeps working as an alias, and one login covers both because they share the same secure cookie. On the new address you sign in with your password (Face ID device-lock stays on nj.zexus.co, where your passkeys were created). The switch flips on once the owner adds the DNS record — until then everything works exactly as before.',
      },
    ],
  },
  {
    version: 'v2.19.0',
    date: '2026-11-24',
    title: 'Navrang Trade: night-desk redesign and no more hidden numbers',
    changes: [
      {
        emoji: '🔎',
        what: 'The portal now shows the real numbers your broker keeps',
        eli5: 'Gold and silver positions carried overnight were showing a buying price of ₹0, because Angel One stores that price in a different field. Now the portal reads the right field, and also shows the live price, expiry date, lot size and product type for every position, plus a full per-account money breakdown (cash, margin used, collateral, MTM). Negative cash is now clearly red, not hidden.',
      },
      {
        emoji: '🌙',
        what: 'A night-desk redesign, built around one glowing lime chart',
        eli5: 'The whole portal was redrawn like a night trading terminal: near-black green-tinted panels, a tidy left-hand menu, and ONE bright lime accent used only where it matters — the refresh button, the menu highlight, and a big glowing family-balance chart up top. Everything else is quiet, so the one number that matters stands out. All 8 tabs and every feature stayed exactly in place.',
      },
    ],
  },
  {
    version: 'v2.20.0',
    date: '2026-12-01',
    title: 'Advance money: add more to the same customer, one running total',
    changes: [
      {
        emoji: '➕',
        what: 'Add Money on an existing advance',
        eli5: 'When a customer who already gave ₹20 lakh hands over ₹25 lakh more, open their advance and tap Add Money instead of creating a second entry. The card now says ₹45 lakh total, and the counter sees one clean balance instead of two. Like topping up the same deposit box instead of opening a new one next to it.',
      },
      {
        emoji: '🧾',
        what: 'Every deposit still gets its own dated receipt',
        eli5: 'The old ₹20 lakh receipt is never rewritten. Each addition keeps its own date, amount and payment method, so the customer can be given a fresh receipt for today\'s ₹25 lakh, and the printed receipt lists every deposit line by line.',
      },
      {
        emoji: '🔒',
        what: 'Money already used on bills stays accounted for',
        eli5: 'If part of the advance was already spent on invoices, adding money does not "reset" it. Only the remaining balance grows, so the books never show more advance than the customer actually has.',
      },
    ],
  },
  {
    version: 'v2.21.0',
    date: '2026-12-08',
    title: 'IE1 HM stamp charge now follows its own item, not the whole bill',
    changes: [
      {
        emoji: '🧮',
        what: 'HM stamp percentage is calculated per item',
        eli5: 'On a multi-item estimate, a 1.7% HM stamp card used to be taken from the total of every item in the quotation. One ring at ₹40,000 and a chain at ₹2,60,000 would charge 1.7% of ₹3,00,000 instead of 1.7% of the ring. Now the percentage is charged only on the item the card sits on, which is what the older bills already do.',
      },
      {
        emoji: '✏️',
        what: 'The % box explains what it does',
        eli5: 'The hint under the HM percentage now says it is a percentage of this item, so the counter staff know exactly what the number will change.',
      },
    ],
  },
  {
    version: 'v2.22.0',
    date: '2026-12-18',
    title: 'IE1 quotation printing and safer resume',
    changes: [
      {
        emoji: '🧾',
        what: 'IE1 quotations use the IE1 print layout',
        eli5: 'Printing an IE1 quotation uses the IE1 quotation instead of the GST quotation layout.',
      },
      {
        emoji: '➕',
        what: 'Previous outstanding is visible on the quotation',
        eli5: 'When udhar is added to a quotation, the printed total explains that extra amount instead of hiding it.',
      },
      {
        emoji: '🔒',
        what: 'Safer quotation resume',
        eli5: 'An unrelated unfinished POS draft cannot silently replace the items in the quotation you chose to continue.',
      },
    ],
  },
  {
    version: 'v2.23.0',
    date: '2026-12-18',
    title: 'Indian number formatting on printed bills',
    changes: [{
      emoji: '🧾',
      what: 'Invoice and quotation print amounts use Indian commas',
      eli5: 'A large amount now prints as ₹2,34,60,334.46, with lakh and crore commas. The amount itself does not change.',
    }],
  },
  {
    version: 'v2.24.0',
    date: '2026-12-18',
    title: 'Previous outstanding, payment modes and safer billing',
    changes: [
      {
        emoji: '💳',
        what: 'Payment mode on settlements and rate cuts',
        eli5: 'Money settlements and rate-cut entries can now be marked RTGS or Cash. The tag shows in the ledger, and a small pencil button lets you correct it in place without deleting the row.',
      },
      {
        emoji: '📒',
        what: 'Previous outstanding (udhar) is shown throughout billing',
        eli5: 'When a customer still owes money from an earlier bill, that old balance can be carried onto the new bill and quotation. It is printed clearly on the PDF, kept out of the round-off calculation, and shown beside the discount in the Excel export.',
      },
      {
        emoji: '🔒',
        what: 'Safer quotation resume and stable HM charges',
        eli5: 'Resuming a saved quotation no longer lets an unrelated unfinished POS draft replace its items or pull in stale totals. A quotation also keeps the HM stamp charges it had when it was saved.',
      },
      {
        emoji: '⚖️',
        what: 'HUID weights stay put after the nightly check',
        eli5: 'A weight recovered from a delivery voucher is no longer wiped out when the nightly BIS check still says weight is not available. Tiny rounding differences also stop a correctly weighed piece from being flagged by mistake.',
      },
      {
        emoji: '📈',
        what: 'Steadier trade history and AI reviews',
        eli5: 'Re-delivered broker fills now resolve to the same trade instead of counting twice, existing history is updated in place on the first sync, and a malformed AI review response is retried rather than leaving an incomplete review.',
      },
    ],
  },
];

export default CHANGELOG;
