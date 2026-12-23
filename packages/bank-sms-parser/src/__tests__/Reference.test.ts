import { BankParserFactory } from '../index';

const ref = (sender: string, body: string) => BankParserFactory.parse(body, sender, 1)?.reference ?? null;

describe('reference extraction', () => {
  test.each([
    ['AD-SBICRD', 'Dear SBI Card Holder, Rs10000 withdrawn from A/c X1234 at ATM. Txn done on 23-12-26 Avl Bal Rs 40000'],
    ['AX-ICICIB', 'ICICI Bank Acct XX123 debited with Rs 10,000.00 on 23-Dec-26. Info: ATM*CASH WDL. Transaction at ATM. Avl Bal Rs 30000'],
    ['VM-AXISBK', 'INR 10000.00 withdrawn from A/c no. XX1234 at ATM on 23-12-26 14:05:11. Avl Bal INR 20000. SMS BLOCKCARD if txn not done by you'],
  ])('%s: a plain word is never a reference', (sender, body) => {
    expect(ref(sender, body)).toBeNull();
  });
});
