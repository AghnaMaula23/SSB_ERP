import { useState } from 'react';
import FinanceLayout from '../components/FinanceLayout.jsx';
import FieldCashReview from '../../admin/approvals/pages/FieldCashReview.jsx';
import WageClaimReview from '../../admin/approvals/pages/WageClaimReview.jsx';
import { parseFinanceRoute } from '../utils/financeRoute.js';
import FinanceApprovalsPage from './FinanceApprovalsPage.jsx';
import PurchaseRequestApproval from './PurchaseRequestApproval.jsx';
import MaterialRequestApproval from './MaterialRequestApproval.jsx';
import ExpenseReportReview from './ExpenseReportReview.jsx';
import PaymentProofReview from './PaymentProofReview.jsx';
import WagePayrollPage from './WagePayrollPage.jsx';
import EquipmentCashLedgerPage from './EquipmentCashLedgerPage.jsx';
import ChartOfAccountsPage from './ChartOfAccountsPage.jsx';
import GeneralLedgerPage from './GeneralLedgerPage.jsx';
import ManualExpensePage from './ManualExpensePage.jsx';
import ClosingPage from './ClosingPage.jsx';
import RevenueVerificationPage from './RevenueVerificationPage.jsx';
import EmployeeListPage from '../../admin/employees/pages/EmployeeListPage.jsx';
import EmployeeFormPage from '../../admin/employees/pages/EmployeeFormPage.jsx';

// Layar periksa per antrean. Kas lapangan & klaim upah memakai layar Admin dengan stage finance.
const DETAIL = {
  pr: PurchaseRequestApproval,
  material: MaterialRequestApproval,
  kas: (props) => <FieldCashReview stage="finance" {...props} />,
  laporan: ExpenseReportReview,
  upah: (props) => <WageClaimReview stage="finance" {...props} />,
  bukti: PaymentProofReview,
};

/** Divisi Finance. Keputusan di detail kembali ke tab antreannya dengan pesan sukses. */
export default function FinanceWorkspacePage({ route, onNavigate, onBackToModules, onSignOut }) {
  const selection = parseFinanceRoute(route);
  const [flash, setFlash] = useState({ route: '', text: '' });
  const listRoute = `finance/approvals/${selection.tab}`;
  const backWithNotice = (text) => { setFlash({ route: listRoute, text }); onNavigate(listRoute); };

  let content;
  if (selection.section === 'upah') content = <WagePayrollPage key={route} />;
  else if (selection.section === 'kas-alat') content = <EquipmentCashLedgerPage key={route} />;
  else if (selection.section === 'coa') content = <ChartOfAccountsPage key={route} />;
  else if (selection.section === 'pendapatan') content = <RevenueVerificationPage key={route} />;
  else if (selection.section === 'gl') content = <GeneralLedgerPage key={route} />;
  else if (selection.section === 'pengeluaran') content = <ManualExpensePage key={route} />;
  else if (selection.section === 'tutup-buku') content = <ClosingPage key={route} />;
  else if (selection.section === 'karyawan') {
    const backToList = (text) => { setFlash({ route: 'finance/karyawan', text }); onNavigate('finance/karyawan'); };
    content = selection.recordId || selection.tab === 'new'
      ? <EmployeeFormPage key={route} basePath="finance/karyawan" employeeId={selection.recordId} onCancel={() => onNavigate('finance/karyawan')} onSaved={backToList} />
      : <EmployeeListPage key={route} basePath="finance/karyawan" division="Divisi Finance" initialNotice={flash.route === route ? flash.text : ''} />;
  }
  else if (selection.recordId) {
    const Detail = DETAIL[selection.tab];
    content = <Detail key={route} recordId={selection.recordId} onDone={backWithNotice} />;
  } else {
    content = <FinanceApprovalsPage key={route} tab={selection.tab} initialNotice={flash.route === route ? flash.text : ''} />;
  }

  return (
    <FinanceLayout active={selection.section} onNavigate={onNavigate} onBackToModules={onBackToModules} onSignOut={onSignOut}>
      {content}
    </FinanceLayout>
  );
}
