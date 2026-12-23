// Indian test cases ported from PennyWise up to 74750215
import { BankParserFactory } from '../BankParserFactory';
import { ParsedTransaction, TransactionType } from '../core/types';

const { INCOME, EXPENSE, CREDIT, INVESTMENT } = TransactionType;
type Case = [name: string, sender: string, message: string, expected: Partial<ParsedTransaction> | null];

function run(suite: string, cases: Case[]) {
  describe(suite, () => {
    test.each(cases)('%s', (_name, sender, message, expected) => {
      const result = BankParserFactory.parse(message, sender, 0);
      if (expected === null) expect(result).toBeNull();
      else expect(result).toMatchObject(expected);
    });
  });
}

const WALLET_CREDIT = 'Rs.40000\ncredited to your PayZapp Wallet\nOn 03-12-2026 09:45:50\nBal:Rs.40000\nNot you? Report:https://example.com/r -HDFC Bank';
const WALLET_DEBIT = 'Rs.8500 Deducted\nFrom PayZapp Wallet\nOn 04-12-2026 19:49:34\nBal: Rs.4136.18\nNot you? Report:\nhttps://example.com/r or SMS BLOCKPZW to 5676712';
const wallet = { bankName: 'PayZapp Wallet', accountLast4: null, merchant: null };

run('PayZapp Wallet', [
  ['credit, PAYZAP sender', 'AX-PAYZAP-S', WALLET_CREDIT, { ...wallet, amount: 40000, type: INCOME, balance: 40000 }],
  ['debit, PAYZAP sender', 'VM-PAYZAP-P', WALLET_DEBIT, { ...wallet, amount: 8500, type: EXPENSE, balance: 4136.18 }],
  ['credit, HDFC sender', 'JM-HDFCBK-S', WALLET_CREDIT, { ...wallet, amount: 40000, type: INCOME }],
  ['debit, bare HDFC sender', 'HDFCBK', WALLET_DEBIT, { ...wallet, amount: 8500, type: EXPENSE }],
  ['bank top-up of the wallet stays with HDFC', 'AX-HDFCBK-S', 'Sent Rs.500.00 From HDFC Bank A/C *1234 To PayZapp Wallet On 04/12/26 Ref 123456789012', { bankName: 'HDFC Bank', amount: 500, type: EXPENSE }],
]);

const WB1 = 'Your a/c no. XXXXXXXXXXXX is debited for Rs.96.00 on 09-12-26 and credited to a/c no. XXXXXXXXXXXX (UPI Ref no 634312247893743).WBSCBL';
const PHONEPE = (merchant: string) => `You've paid Rs.14.36 via PhonePe wallet for ${merchant}. Not you? Call us on 022-00000000. Remaining balance: Rs.0. To top-up click https://phone.pe/PHONPE/ws`;
const tmb = 'Your A/c No.XXXX1111 is debited with Rs.487.21 on 09-10-2026 06:19 PM and UTIB A/c linked to testshop.offline@axl is credited (UPI Ref No.628200000001).Current AVBL bal is Rs.1234.73 - TMB';

run('New banks', [
  ['WBSCBL UPI debit', 'JX-WBSCBL-S', WB1, { bankName: 'West Bengal State Co-operative Bank', amount: 96, type: EXPENSE, merchant: 'UPI Payment', reference: '634312247893743', accountLast4: null }],
  ['WBCBL token', 'JK-WBCBL-S', WB1, { bankName: 'West Bengal State Co-operative Bank' }],
  ['PhonePe wallet payment', 'JD-PHONPE-S', PHONEPE('SAMPLE KIRANA STORE'), { bankName: 'PhonePe Wallet', amount: 14.36, type: EXPENSE, merchant: 'SAMPLE KIRANA STORE', balance: 0 }],
  ['PhonePe merchant with income words', 'VM-PHONPE', PHONEPE('LOADED FRIES REFUND CORNER'), { type: EXPENSE, merchant: 'LOADED FRIES REFUND CORNER' }],
  ['PhonePe non-wallet is ignored', 'JD-PHONPE-S', "You've paid Rs.250.00 to SAMPLE SHOP via UPI from your bank account.", null],
  ['Suryoday card spend', 'JM-SSFBNK-T', 'Rs 553.00 spent on Stable Money Suryoday SFB CC 1111 on 20-10-2026 at 23:38:50. Avlb Rs 41628.18 Not you SMS BLOCK CC 1111 to 9000000000. Convert to EMI? visit: https://cc.suryoday.bank.in/emi-web SSFBNK-T', { bankName: 'Suryoday Small Finance Bank', amount: 553, type: CREDIT, accountLast4: '1111', creditLimit: 41628.18, isFromCard: true, merchant: null, balance: null }],
  ['Suryoday thousands', 'VM-SSFBNK-T', 'Rs 12,500.50 spent on Suryoday SFB CC 2222 on 21-10-2026 at 10:05:11. Avlb Rs 29,127.68 Not you SMS BLOCK CC 2222 to 9000000000.', { amount: 12500.5, creditLimit: 29127.68 }],
  ['Suryoday OTP', 'JM-SSFBNK-T', '123456 is the OTP for your Suryoday SFB CC 1111 transaction of Rs 553.00. Do not share it with anyone. SSFBNK-T', null],
  ['SVC UPI debit', 'SVC', 'SVC Bank A/c *1111 DEBITED for Rs.30.00 Clr Bal Rs.696.96. CR UPI/DR/600000000001/TEST PAYEE/. Not You? SMS STOPUPI to 9000000000 /Call 18000000000', { bankName: 'SVC Co-operative Bank', amount: 30, type: EXPENSE, merchant: 'TEST PAYEE', accountLast4: '1111', balance: 696.96, reference: '600000000001' }],
  ['TMB UPI debit', 'VA-TMBANK-S', tmb, { bankName: 'Tamilnad Mercantile Bank', amount: 487.21, type: EXPENSE, merchant: 'testshop.offline', accountLast4: '1111', balance: 1234.73, reference: '628200000001' }],
  ['TTB keeps its own senders', 'TMB', 'ttb: Payment 1,500.00 THB via PromptPay A/C x9012 Bal 7,200.00 THB', { bankName: 'TTB' }],
]);

describe('app package names', () => {
  test.each(['com.phonepe.app', 'com.hdfc.payzapp'])('%s is not claimed by an SMS wallet parser', (sender) => {
    const names = BankParserFactory.getParsers(sender).map((p) => p.getBankName());
    expect(names).not.toContain('PhonePe Wallet');
    expect(names).not.toContain('PayZapp Wallet');
  });
});

const pixel = (amount: string, vpa: string) => `A transaction of Rs. ${amount} was made using your HDFC Bank Pixel Play Credit Card at ${vpa}@axis via UPI 000000000000 on 16/11/26 at 21:37. Not you? Block your Card: https://example.invalid/b or SMS BLOCKPCC 0000 to 1800000000`;
const spent = (merchant: string) => `Spent Rs.572.25 On HDFC Bank Card 0000 At ${merchant} On 2026-11-22:08:26:20.Not You? To Block+Reissue Call 0000000000/SMS BLOCK CC 0000 to 0000000000`;

run('HDFC', [
  ['interest deposit is income', 'JM-HDFCBK-S', 'Update! INR 6,657.00 deposited in HDFC Bank A/c XX1111 on 30-SEP-26 for Interest paid till 30-SEP-2026.Avl bal INR 12,28,554.72. Cheque deposits in A/C are subject to clearing', { amount: 6657, type: INCOME, accountLast4: '1111', balance: 1228554.72 }],
  ['payment for an EMI due on a date', 'AD-HDFCBK-S', 'Sent Rs.5000.00 From HDFC Bank A/C *1111 To TEST MERCHANT for EMI due on 05-10-26 Ref 123456789012', { amount: 5000, type: EXPENSE }],
  ['credit for rent due on a date', 'AD-HDFCBK-S', 'Update! INR 2,000.00 deposited in HDFC Bank A/c XX1111 on 01-OCT-26 for rent due on 01-OCT-26.Avl bal INR 9,000.00', { amount: 2000, type: INCOME }],
  ['PIXEL card spend', 'AD-HDFCBK-S', 'Rs 1368.00 used on HDFC Bank PIXEL Card at TEST MERCHANT on 05/10/26 09:03.Not You? SMS BLOCKPCC 2222 to 1800000000 or https://example.invalid/b', { amount: 1368, type: CREDIT, merchant: 'TEST MERCHANT', accountLast4: '2222', isFromCard: true }],
  ['merchant containing On', 'AD-HDFCBK-S', spent('..GAME ON'), { type: CREDIT, merchant: 'GAME ON' }],
  ['dot-padded merchant', 'AD-HDFCBK-S', spent('..SAMPLE CAFE HOUSE'), { merchant: 'SAMPLE CAFE HOUSE' }],
  ['truncated merchant', 'AD-HDFCBK-S', spent('..SAMPLE CAFE HOU_'), { merchant: 'SAMPLE CAFE HOU' }],
  ['Pixel Play UPI', 'JM-HDFC-BK', pixel('2,379.11', 'credpay.redbus'), { amount: 2379.11, type: CREDIT, merchant: 'credpay.redbus', accountLast4: '0000' }],
  ['Pixel Play numeric VPA', 'JM-HDFC-BK', pixel('2,222', '0000000000'), { amount: 2222, merchant: '0000000000' }],
  ['Pixel Play block prompt', 'JM-HDFC-BK', 'Block your HDFC Bank Pixel Play Credit Card for transactions above Rs. 5,000.00? SMS BLOCKPCC 0000 to 1800000000', null],
  ['refund initiated has no merchant', 'VM-HDFCBK-S', 'Refund initiated: Amt: Rs.34274.66 on HDFC Bank Credit Card 1111. To receive your Refund,please update your Bank details: TnC.', { amount: 34274.66, type: INCOME, accountLast4: '1111', merchant: null }],
  ['debit towards SmartEMI', 'AD-HDFCBK-S', 'Rs.3282.00 debited from HDFC Bank A/c XX1111 on 05-10-26 towards SmartEMI. Avl bal Rs.5000.00', { amount: 3282, type: EXPENSE }],
  ['SmartEMI offer naming a past spend', 'AX-HDFCBN-P', 'More spends, smaller payments. Convert Rs.3619 spent on your HDFC Bank Credit Card ending xx0000 to SmartEMI: https://example.com/a T&C', null],
  ['payee containing sip', 'HDFCBK', 'Sent Rs.450.00 From HDFC Bank A/C *1234 To GOSSIP CAFE On 12/12/26 Ref 567890567890 Not You? Call 18005556789/SMS BLOCK UPI to 7305556789', { amount: 450, type: EXPENSE, merchant: 'GOSSIP CAFE' }],
  ['handle containing kite', 'CP-HDFCBK-S', 'Rs.500.00 debited from A/c XX1234 on 20-Oct-25 to testkitepayee@okaxis (UPI Ref No 123456789012)', { type: EXPENSE }],
]);

const netflix = 'Your account has been debited with Rs 649.00 towards Netflix Entertainment Ser for AutoPay MERCHANTMANDATE. RRN 421723106963.';
const emi = (info: string) => `ICICI Bank Acc XX710 debited Rs. 5,000.00 on 10-Nov-26 ${info}.Avl Bal Rs. 45,000.00.To dispute call 0000000000`;

run('ICICI', [
  ['foreign card debit', 'VM-ICICIT-S', 'Dear Customer, GBP 1,202.00 is debited on ICICI Bank Credit Card XX0000 on 09-Jan-23. Info: TESTCOLLEGE. Available Limit: INR 3,30,022.99. Call on 1800000000 for dispute or SMS BLOCK 0000 to 1800000000', { amount: 1202, currency: 'GBP', accountCurrency: 'INR', type: CREDIT, merchant: 'TESTCOLLEGE' }],
  ['merchant from Info:', 'VM-ICICIT-S', 'Dear Customer, INR 1,222.65 is debited on ICICI Bank Credit Card XX0000 on 17-Jan-22. Info: Amazon. Available Limit: INR 2,43,622.73. Call on 1800000000 for dispute or SMS BLOCK 0000 to 1800000000', { amount: 1222.65, type: CREDIT, merchant: 'Amazon' }],
  ['merchant from Info-', 'JD-ICICIT-S', 'Dear Customer, Rs 250.00 debited from ICICI Bank Prepaid Card 1234 on 17-Nov-26. Info- SAMPLE CAFE. The Available Balance is Rs 1,000.00 . Call 0000000000 for dispute or SMS BLOCK 1234 to 0000000000.', { amount: 250, type: EXPENSE, merchant: 'SAMPLE CAFE' }],
  ['SmartEMI offer', 'VM-ICICIT-S', 'UPDATE : You can convert  your Credit Card xx0000 outstanding bill of Rs.27169.6 into SmartEMI of Rs.3282 + GST for 9 months. To use this service SMS "SMARTEMI YES" to 1800000000. Ignore if any amount is already paid from your statement.', null],
  ['OTP quoting INR', 'AX-ICICIT-S', '123456 is One-Time Password for INR 478.00 transaction towards SAMPLE MERCHANT using ICICI Bank INR Prepaid Card XX1234. OTPs are SECRET.', null],
  ['skipped auto debit', 'BP-ICICIT-S', 'Auto debit of SAMPLEFIBER bill of Rs 1234.50 for 100000000001 not processed as bill already paid via ICICI Bank on 01-Jan-30', null],
  ['real debit mentioning a skipped duplicate', 'AX-ICICIT-S', `${netflix} Duplicate request not processed as bill already paid.`, { amount: 649, type: EXPENSE }],
  ['loan advert', 'JM-ICICIS-P', 'Get a Personal Loan up to Rs 10 lakh credited to your Savings Account through your ICICI Bank Credit Card. Give a missed call to 08000000000. T&Cs apply.', null],
  ['debit with a loan advert appended', 'AX-ICICIT-S', `${netflix} Get a Personal Loan up to Rs 10 lakh.`, { amount: 649, type: EXPENSE }],
  ['NEFT credited to beneficiary', 'JD-ICICIT-S', 'ICICI BANK NEFT Transaction with reference number IN00000000000000 for Rs. 22050.00 has been credited to the beneficiary account on 01-02-2026 at 10:32:51', null],
  ['EMI to housing lender', 'BP-ICICIT-S', emi('InfoACH*LICHousin'), { type: EXPENSE }],
  ['EMI to BAJAJ FINSERV', 'BP-ICICIT-S', emi('InfoACH*BAJAJ FINSERV EMI'), { type: EXPENSE }],
  ['Edelweiss loan EMI', 'BP-ICICIT-S', emi('InfoNACH*EDELWEISS FINANCE LOAN EMI'), { type: EXPENSE }],
  ['Edelweiss SIP', 'BP-ICICIT-S', emi('InfoNACH*EDELWEISS FINANCIAL SERVICES'), { type: INVESTMENT }],
  ['ACH debit stays investment', 'BP-ICICIT-S', emi('InfoACH*BD-ACHKFL'), { type: INVESTMENT }],
]);

const pnbCard = (body: string) => `PNB Credit Card 1234 debited with ${body} -PNB`;
const PNB = 'VM-PNBSMS-S';

run('PNB', [
  ['UPI payee', PNB, 'A/c X0000 debited INR 125.00 Dt 01-01-26 12:00:00 to Swiggy thru UPI:000000000001..Bal INR 9000.00-PNB', { amount: 125, type: EXPENSE, merchant: 'Swiggy', accountLast4: '0000', reference: '000000000001', balance: 9000 }],
  ['card UPI spend', 'VA-PNBCCD-S', pnbCard('Rs.270 [CODE:VG9918] at ombk.aaeh000000abcd@mbk on 04-10-2026 20:44 through UPI: 627768901810 Avl limit Rs. 48882.5.'), { amount: 270, type: CREDIT, merchant: 'ombk.aaeh000000abcd', reference: '627768901810', accountLast4: '1234', creditLimit: 48882.5, isFromCard: true }],
  ['card multi-word merchant', 'AD-PNBCCD', pnbCard('Rs.1,499 [CODE:AB1234] at AMAZON INDIA on 05-10-2026 10:12 through UPI: 123456789012 Avl limit Rs. 47383.5.'), { amount: 1499, type: CREDIT, merchant: 'AMAZON INDIA' }],
  ['account debit towards card stays expense', PNB, 'Ac XX1111 debited with Rs.270.00 on 05-10-2026 towards PNB credit card payment. Avl Bal Rs.5000.00 -PNB', { amount: 270, type: EXPENSE }],
  ['card bill payment received', 'VA-PNBCCD-S', 'Thank you Rs.668.79/- has been received as payment towards your PNB credit card  XX1234 via Online Payment. Your available credit limit is Rs.50000. - PNB', null],
  ['slash payee', PNB, 'A/c X0000 credited INR 125.00 From Example Shop Ltd/UPI:000000000003. Bal INR 9000.00-PNB', { amount: 125, type: INCOME, merchant: 'Example Shop', balance: 9000 }],
  ['numeric slash field', PNB, 'A/c X0000 credited INR 125.00 From 000000/UPI:000000000004. Bal INR 9000.00-PNB', { merchant: 'UPI Transaction' }],
  ['rupee credit', PNB, 'A/c X0000 credited ₹125.00 From Example Shop/UPI:000000000006. Bal INR 9000.00-PNB', { amount: 125, type: INCOME, balance: 9000 }],
  ['rupee debit', PNB, 'A/c X0000 debited ₹125.00 to Example Shop thru UPI:000000000005. Bal INR 9000.00-PNB', { amount: 125, type: EXPENSE, merchant: 'Example Shop' }],
  ['credited for, by payee', PNB, 'A/c X0000 credited for INR 125.00 on 01-01-2026 by Example Shop thru UPI.Avl INR 9000.00(UPI:000000000001).-PNB', { amount: 125, type: INCOME, merchant: 'Example Shop', reference: '000000000001', balance: 9000 }],
  ['credited by ₹', PNB, 'A/c X0000 credited by ₹125.00 on 01-01-2026 by Example Shop thru UPI.Avl INR 9000.00-PNB', { amount: 125, merchant: 'Example Shop' }],
  ['debitcard RRN', PNB, 'Ac XX0000 Debited by ₹125.00,01-01-2026 12:00:00 RRN-000000000001 thru Debitcard XXXX0000.Aval Bal INR 9000.00 CR.-PNB', { amount: 125, type: EXPENSE, merchant: 'Debit Card Transaction', accountLast4: '0000', reference: '000000000001' }],
  ['named debitcard merchant', PNB, 'Ac XX0000 Debited by INR 125.00 thru Debitcard XXXX0000 at Example Shop on 01-01-2026. Aval Bal INR 9000.00-PNB', { merchant: 'Example Shop' }],
  ['three digit mask', PNB, 'Your a/c no XX000 is credited by Rs 125.00 on 01-01-2026 (IMPS Ref no 000000000001)-PNB', { accountLast4: '000' }],
  ['long mask', PNB, 'Ac XX10000 Debited by INR 125.00,01-01-2026 RRN-000000000001 thru Debitcard XXXX0000.Aval Bal INR 9000.00 CR.-PNB', { accountLast4: '0000' }],
  ['other bank ATM', PNB, 'Ac XX0000 debited with Rs.25.00,01-01-2026 12:00:00 through Debitcard XXXX0000 on other bank ATM. Balance Rs.9000.00-PNB', { amount: 25, merchant: 'ATM Transaction' }],
]);

const imps = (name: string, sep = '-') => `Dear Customer, Your a/c no. XXXXXXXX1234 is credited by Rs.2500.50 on 12-11-26 by a/c linked to mobile XXXXXXXXXX${sep}${name} (IMPS Ref no 510048508040).If not done by you, call 1800000000. -SBI`;
const impsOut = { amount: 2500.5, type: INCOME, reference: '510048508040', accountLast4: '1234' };

run('SBI', [
  ['NEFT delivery report', 'JM-SBIPSG-S', 'Dear Customer, Your NEFT of Rs 1,000.00 with UTR SBIN000000000000 DTD 01/01/2026 credited to Beneficiary AC NO. XX1111 at BKID0000000 on 01/01/2026 at 10:00 AM.-SBI', null],
  ['bill pay alert', 'JD-SBICRD-S', 'SBI Card Bill Pay Alert! Dear Cardholder, you have a new Jio Postpaid Fetch and Pay bill with account no. XXXXXXXXXX for Rs. 1234.56 due by 20-Nov-2026. Click here to pay now: https://ila.sbicard.com/d/ebp - SBI Card', null],
  ['card spend still parses', 'JD-SBICRD-S', 'Rs.499.00 spent on your SBI Credit Card ending with 1234 at JIOPOSTPAID on 15/11/26. Trxn. not done by you? Report at https://sbicard.com/Dispute', { amount: 499, type: CREDIT, merchant: 'JIOPOSTPAID', accountLast4: '1234' }],
  ['IMPS payer', 'AD-SBINB-S', imps('SAMPLE USER'), { ...impsOut, merchant: 'SAMPLE USER' }],
  ['IMPS dotted payer', 'AD-SBINB-S', imps('SAMPLE Q. USER'), { merchant: 'SAMPLE Q. USER' }],
  ['IMPS en dash, X-initial payer', 'AD-SBINB-S', imps('XAMPLE USER', '\u2013'), { merchant: 'XAMPLE USER' }],
  ['IMPS spaced separator', 'AD-SBINB-S', imps('SAMPLE USER', ' - '), { merchant: 'SAMPLE USER' }],
  ['staff retention alert', 'VM-CBSSBI-S', 'Rs 40,62,970.00 has been credited in CA no. XXXXX000000 of SAMPLE TRADERS. Please Contact customer to explore possibility of retention of funds in CA-SBI', null],
  ['customer care footer still parses', 'VM-SBIINB-S', 'Rs.500 debited from A/c X0000 on 13Sep25. Avl Bal Rs.1000. If not done by you, contact customer care.', { amount: 500, type: EXPENSE }],
]);

const dr = (payee: string) => `Dear Customer, Acct XX123 Dr. INR 80.00 on 18/10/2026 to ${payee}; UPI: 600000000006; Bal INR 3,669.50. Not you? SMS BLOCKUPI to 9000000000-CanaraBank`;
const cr = (amount: string, who: string, rail: string) => `A/c XX123 Cr INR ${amount} on 30/11/26 from ${who}; ${rail}; Bal INR 1,05,000.00-CanaraBank`;

run('Canara', [
  ['UPI credit payer', 'JM-CANBNK-S', 'Dear Customer, Acct XX123 credited with INR 1,000.00 on 18-10-26 from TEST PAYEE; UPI:600000000001; Bal INR 5,000.00-CanaraBank', { amount: 1000, type: INCOME, merchant: 'TEST PAYEE', accountLast4: '123', balance: 5000 }],
  ['UPI debit VPA', 'JM-CANBNK-S', dr('testshop@ybl'), { type: EXPENSE, merchant: 'testshop' }],
  ['payee with initials', 'JM-CANBNK-S', dr('M. K. STORES'), { merchant: 'M. K. STORES' }],
  ['card bill payment', 'AX-CANBNK-S', 'Payment of INR 1500.0 received for CanaraBank CreditCard 4321 on 05-11-2026. Avl limit: INR 50000.0', null],
  ['compact IMPS credit', 'JD-CANBNK-S', cr('1,00,000.00', 'TEST PAYER', 'IMPS: 123456789012'), { amount: 100000, type: INCOME, merchant: 'TEST PAYER', reference: '123456789012', balance: 105000 }],
  ['compact NEFT credit', 'JD-CANBNK-S', cr('2,500.00', 'TEST EMPLOYER', 'NEFT: N334260123456789'), { merchant: 'TEST EMPLOYER', reference: 'N334260123456789' }],
  ['compact one-digit decimal', 'JD-CANBNK-S', cr('100.5', 'TEST PAYER', 'IMPS: 123456789012'), { amount: 100.5 }],
  ['reminder quoting Cr INR', 'JD-CANBNK-S', 'Reminder: scheduled IMPS Cr INR 500.00 to A/c XX123 is due on 30/11/26-Canara Bank', null],
  ['promo quoting Cr INR', 'JD-CANBNK-S', 'Get Cr INR 500.00 cashback on your first UPI payment. Offer valid till 31/12/26. T&C apply.-Canara Bank', null],
]);

const trf = (payee: string) => `Your a/c XX1111 debited for Rs.500.00 on 06-10-26 trf to ${payee}. UPI:6*********39.For dispute SMS BLOCK 1111 to 1800000000 -KarnatakaBank`;

run('Karnataka', [
  ['payee', 'VA-KBLBNK-T', trf('Test Distributor'), { amount: 500, type: EXPENSE, merchant: 'Test Distributor', accountLast4: '1111', reference: null }],
  ['payee with initials', 'BG-KBLBNK-T', trf('M. K. STORES'), { merchant: 'M. K. STORES' }],
  ['multi-word payer', 'AD-KBLBNK-S', 'Your a/c XX1111 is credited by Rs.20.00 from TEST PAYER on 19-10-26 (UPI Ref no 600000000001)-Karnataka Bank', { type: INCOME, merchant: 'TEST PAYER' }],
  ['upcoming AutoPay', 'VA-KBLBNK-S', 'For the upcoming UPI AutoPay Mandate set for 01-11-2026 05:30:00 , your account will be debited with Rs.229.00 towards Google Play for the GOOGLE, UPI Ref No 850000000000 - Karnataka Bank', null],
]);

const axisSpent = (where: string) => `Spent INR 623 ${where}. Not you? SMS BLOCK 1234 to +919951860002.`;
const impsBody = (head: string) => `${head}\nRef: IMPS/P2A/510048508040/ABC100/XYZ\nFor any details, call 1800000000 - Axis Bank`;

run('Kotak and Axis', [
  ['Kotak ATM', 'JM-KOTAKB-S', 'Rs.1900.00 withdrawn via Kotak Debit Card XX01111 on 15/10/2026 at S1BN000000001. Avl Bal Rs.5000.27 Not you?Tap https://kotak.bank.in/KBANKT/Fraud', { amount: 1900, type: EXPENSE, merchant: 'ATM Withdrawal', accountLast4: '1111', balance: 5000.27 }],
  ['Kotak payee containing otp/asba', 'VM-KOTAKB-S', 'Rs. 5000 credited to your Kotak Bank a/c XX1111 via NEFT from beneficiary SHOTPUT CASBAH TRADERS. UTR Ref. HDFCH00000000000', { amount: 5000, type: INCOME, merchant: 'SHOTPUT CASBAH TRADERS' }],
  ['OTP glued to its code', 'VM-KOTAKB-S', 'OTP123456 to confirm Rs. 5000 debited from your Kotak Bank a/c XX1111. Do not share it with anyone.', null],
  ['Axis IST at, multi-line', 'AX-AXISBK-S', axisSpent('\nusing Axis Bank Credit Card no. XX1234 on 24-10-26 17:31:29 IST at \nSWIGGY FOOD. \nAvl limit: INR 50376.49'), { amount: 623, type: CREDIT, merchant: 'SWIGGY FOOD', accountLast4: '1234', creditLimit: 50376.49 }],
  ['Axis IST at, single line', 'AX-AXISBK-S', axisSpent('using Axis Bank Credit Card no. XX1234 on 24-10-26 11:07:10 IST at BLINKIT. Avl limit: INR 50999.49'), { merchant: 'BLINKIT' }],
  ['Axis bill-due reminder', 'AX-AXISBK-S', 'Airtel Postpaid Fetch and Pay bill of INR 293.82 due on 28-09-26. Pay on https://example.invalid/pay and get instant cashback - Axis Bank', null],
  ['Axis debit mentioning a due date', 'AX-AXISBK-S', 'INR 5,000.00 debited from A/c XX1111 for EMI due on 05-10-26. Avl Bal INR 10,000.00', { amount: 5000, type: EXPENSE }],
  ['Axis foreign spend', 'AX-AXISBK-S', 'Spent USD 100 Axis Bank Card no. XX0000 14-12-25 23:32:40 IST TESTMERCHANT / Avl Limit: INR 57888.3 Not you? SMS BLOCK 0000 to 1800000000', { amount: 100, currency: 'USD', accountCurrency: 'INR', type: CREDIT, creditLimit: 57888.3 }],
  ['Axis older foreign layout', 'AX-AXISBK-S', 'Spent Card no. XX0000 USD 10 14-12-25 23:32:40 IST TESTMERCHANT Avl Lmt INR 35182.45 Not you? SMS BLOCK 0000 to 1800000000', { amount: 10, currency: 'USD', type: CREDIT }],
  ['Axis IMPS credit', 'AD-AXISBK-S', impsBody('INR 1,500.00 credited to A/c no. XX1234 at 05-11-2026 10:30:45 IST'), { amount: 1500, type: INCOME, merchant: 'IMPS Credit', reference: '510048508040', accountLast4: '1234' }],
  ['Axis IMPS received', 'AD-AXISBK-S', impsBody('INR 1,500.00 received in A/c no. XX1234'), { type: INCOME, merchant: 'IMPS Credit' }],
]);

const scapia = (merchant: string) => `Hi! Your txn of ₹450.00 at ${merchant} on your Scapia Federal RuPay credit card was successful. Not you? Go to Scapia support on the app.- Federal Bank`;
const fed = (vpa: string) => `Debited Rs 123.45 from a/c X9999 on 10Jan26 12:34 via UPI to ${vpa}. Ref 123456789012.Bal Rs 1245.46. Not you?Call 0000000000 -Federal Bank`;

run('Federal, NSDL, City Union', [
  ['Scapia dotted merchant', 'VM-FEDSCP-S', scapia('TESTSHOP.COM'), { type: CREDIT, merchant: 'TESTSHOP.COM' }],
  ['Scapia VPA', 'VM-FEDSCP-S', scapia('testshop@ybl'), { merchant: 'testshop' }],
  ['Scapia numeric VPA', 'VM-FEDSCP-S', scapia('000111@ybl'), { merchant: '000111' }],
  ['Federal payee VPA', 'JK-FEDBNK-T', fed('sampleshop@o'), { amount: 123.45, type: EXPENSE, merchant: 'sampleshop@o', accountLast4: '9999' }],
  ['Federal "vi" inside a word', 'JK-FEDBNK-T', fed('sample.services@o'), { merchant: 'sample.services@o' }],
  ['NSDL bank account before VPA', 'JD-NSDLPB-S', 'A/c XX1128 debited Rs 1350.00 on 24-Oct-26 for linked Test Bank PPI A/c XX9999 to testpayee@axl. UPI Ref 600000000003 - NSDLPB', { amount: 1350, merchant: 'testpayee', accountLast4: '1128' }],
  ['CUB Autopay', 'JK-CUBANK-S', 'Your account has been successfully debited with 50.00 on 2026-11-06 towards EXAMPLE TECHNOLOGY PRIVATE LIMITED UPI Autopay,0a1b2c3d4e5f60718293a4b5c6d7e8f9@ybl -CUB', { amount: 50, type: EXPENSE, merchant: 'EXAMPLE TECHNOLOGY' }],
  ['CUB advance notice', 'JK-CUBANK-S', 'Your account will be debited with Rs.50.00 on 12-11-2026 towards EXAMPLE TECHNOLOGY PRIVATE LIMITED UPI Autopay. -CUB', null],
]);

const equitas = (body: string) => `INR 250.00 debited from Equitas-1234 via UPI -Ref:123456789012 ${body}.Bal INR 24,750.00.Not U?SMS BLOCK UPI to 7045030000`;
const idbi = (bal: string, who: string) => `IDBI Bank Acct XX1234 debited for Rs 500.00 on 31-Oct-26; Bal Rs ${bal} ${who} credited. UPI:123456789012. To Block UPI send SMS UPIBLOCK <Mob. No> to 07799726511  or call 18002094324-IDBI Bank`;

run('Equitas and IDBI', [
  ['Equitas to merchant on date', 'CP-EQUTAS-S', equitas('to Zomato Media Pri on 30-10-26'), { amount: 250, type: EXPENSE, merchant: 'Zomato Media Pri', accountLast4: '1234', balance: 24750, reference: '123456789012' }],
  ['Equitas no merchant', 'CP-EQUTAS-S', equitas(' on 27-10-26'), { merchant: 'UPI Transaction' }],
  ['Equitas merchant starting with BLOCK', 'CP-EQUTAS-S', equitas('to BLOCK A GROCERY on 30-10-26'), { merchant: 'BLOCK A GROCERY' }],
  ['IDBI UPI debit', 'BZ-IDBIBK-S', idbi('50000.00', 'TEST MERCHANT'), { amount: 500, type: EXPENSE, merchant: 'TEST MERCHANT', accountLast4: '1234', balance: 50000, reference: '123456789012' }],
  ['IDBI integer balance', 'BZ-IDBIBK-S', idbi('50000', 'JOHN DOE'), { merchant: 'JOHN DOE', balance: 50000 }],
  ['IDBI UPI credit', 'BZ-IDBIBK-S', 'Dear Customer, Acct XX1234 is credited with Rs 500.00 on 24-Oct-26 from JOHN DOE. UPI:112233445566 Avl Bal Rs 5000.00-IDBI Bank', { amount: 500, type: INCOME, merchant: 'JOHN DOE', balance: 5000 }],
]);

const union = (dir: string, payee: string) => `Union Bank of India A/c*1234 ${dir} Rs166.00 on 15-11-26 21:26 by MB 6600000000 ${payee}, Bal Rs137.57 Not U?Call 18002333/SMS BLOCK 1234 to 0000000000`;
const indus = 'Your account XXXXXXX1234 is credited by Rs.54321 on 07-11-25 received from account XXXXXXX4321/TESTACHSHOP (IMPS Ref no. 123456789). Call 18602677777 to report issue-IndusInd Bank';

run('Slice, Union, IndusInd, Juspay, HSBC', [
  ['Slice repayment SMS', 'JK-SLCBNK-T', 'Repayment of Rs.2,418 received for the slice credit card. The amount has been credited to your card account - slice', null],
  ['Slice repayment notification', 'SLICE', 'Repayment successful ✅ Payment of ₹2,418 received for the slice credit card', null],
  ['Slice failed repayment', 'AX-SLCBNK-S', 'Your repayment of Rs.1,250 has failed. Any amount deducted would be credited back in 5-7 days to your original source account. Please try again - slice', null],
  ['Union short Dr', 'JX-UNIONB-S', union('Dr', 'SAMPLE STORE'), { amount: 166, type: EXPENSE, merchant: 'SAMPLE STORE', accountLast4: '1234', balance: 137.57, reference: '6600000000' }],
  ['Union short Cr from investment platform', 'JX-UNIONB-S', union('Cr', 'GROWW'), { type: INCOME }],
  ['Union short Dr to investment platform', 'JX-UNIONB-S', union('Dr', 'GROWW'), { type: INVESTMENT }],
  ['Union OTP quoting Dr', 'JX-UNIONB-S', 'OTP 123456 for A/c*1234 Dr Rs166.00. Do not share.', null],
  ['IndusInd name containing ach', 'VM-INDUSB-T', indus, { amount: 54321, type: INCOME, merchant: 'TESTACHSHOP' }],
  ['IndusInd ACH CR', 'AD-INDUSIND-S', 'INR 1,200.00 deposited in your IndusInd A/C XX1234 through ACH CR on 07-11-25. Call 18602677777 to report issue-IndusInd Bank', { type: INCOME }],
  ['Amazon Pay credit', 'JUSPAY', 'Your Apay Wallet is credited with INR 100.00', { amount: 100, type: INCOME }],
  ['Amazon Pay refund', 'JUSPAY', 'INR 100.00 refunded to your Apay Wallet. Updated Balance is INR 500.00', { type: INCOME }],
  ['Amazon Pay received', 'APAY', 'INR 100.00 received in your Apay Wallet', { type: INCOME }],
  ['HSBC balance requirement notice', 'VA-HSBCIM-S', 'Dear Customer, we observe no salary credits in your HSBC account for the quarter July -September 2026. Please initiate salary credit or build the quarterly TRB of INR 150,000 for the quarter October  December 2026 to avoid service charges.', null],
]);
