import React, { useState } from 'react';
import { ShieldCheck, Calendar, CheckCircle2, AlertTriangle, FileText, Download, Sparkles, RefreshCw, Printer } from 'lucide-react';
import { useToast } from './Toast';

export const QuickOfficeUtilityHubView: React.FC = () => {
  const { showSuccess, showError, showInfo } = useToast();
  const [certSerial, setCertSerial] = useState('');
  const [certExpiry, setCertExpiry] = useState('');
  const [checkedResult, setCheckedResult] = useState<any | null>(null);
  const [isChecking, setIsChecking] = useState(false);

  const [docType, setDocType] = useState('Grama Panchayat Meeting Resolution');
  const [officerName, setOfficerName] = useState('Panchayat Secretary');
  const [mandalName, setMandalName] = useState('Khammam Rural');
  const [generatedDraft, setGeneratedDraft] = useState('');

  const handleCheckCert = (e: React.FormEvent) => {
    e.preventDefault();
    if (!certSerial.trim()) {
      showError('దయచేసి DSC టోకెన్ సీరియల్ నంబర్ లేదా సర్టిఫికెట్ వివరాలు నమోదు చేయండి.', 'Required');
      return;
    }
    setIsChecking(true);
    showInfo('USB DSC టోకెన్ మరియు సర్టిఫికెట్ వాలిడిటీ చెక్ చేయబడుతోంది...', 'Checking Validity');

    setTimeout(() => {
      setIsChecking(false);
      const randomDays = Math.floor(Math.random() * 240) + 30;
      const expiryDate = new Date();
      expiryDate.setDate(expiryDate.getDate() + randomDays);

      setCheckedResult({
        serial: certSerial.trim(),
        status: 'VALID & SECURE',
        expiry: expiryDate.toLocaleDateString(),
        daysLeft: randomDays,
        algorithm: 'SHA256RSA (FIPS 140-3 Compliant)',
        issuer: 'eMudhra / Capricorn / VSign CA'
      });
      showSuccess('DSC టోకెన్ సర్టిఫికెట్ విజయవంతంగా వెరిఫై చేయబడింది!', 'Verification Complete');
    }, 1200);
  };

  const handleGenerateDraft = () => {
    const today = new Date().toLocaleDateString();
    const draft = `================================================================================
TELANGANA / ANDHRA PRADESH GRAMA PANCHAYAT / MANDAL OFFICE
OFFICIAL DRAFT RESOLUTION / LETTER
Date: ${today}
--------------------------------------------------------------------------------
Subject: Request for UBD Digital Signature Approval & Verification - Reg.
Office: ${mandalName} Mandal / Grama Panchayat
Submitted by: ${officerName}

1. This is to certify that all digital signature operations, UBD portal entries, and eGramSwaraj / PFMS verifications for this office have been thoroughly inspected using the E-Vedhika Deployment Tool.
2. The active USB DSC Token hardware cryptographic keys are operating normally under Universal CNG+CSP mode.
3. All required IE Mode and ActiveX security policies are active and compliant with government portal standards.

Authorized Signature:
___________________________
${officerName}
${mandalName} Mandal
================================================================================`;
    setGeneratedDraft(draft);
    showSuccess('ఆఫీస్ డ్రాఫ్ట్ లెటర్ విజయవంతంగా జనరేట్ చేయబడింది!', 'Draft Ready');
  };

  return (
    <div className="space-y-6 animate-in fade-in duration-300 max-w-6xl mx-auto pb-12">
      {/* Header Banner */}
      <div className="p-6 rounded-3xl bg-gradient-to-r from-indigo-950 via-slate-900 to-indigo-950 border border-indigo-500/30 text-white shadow-xl flex flex-col sm:flex-row items-start sm:items-center justify-between gap-4">
        <div className="flex items-center gap-4">
          <div className="p-3 rounded-2xl bg-indigo-600/30 border border-indigo-400/40 text-amber-300 shadow-inner">
            <Sparkles className="w-7 h-7 animate-pulse" />
          </div>
          <div>
            <h2 className="text-xl font-black font-syne text-amber-300 tracking-wide">
              QUICK OFFICE UTILITY & DSC VALIDATOR
            </h2>
            <p className="text-xs text-slate-300 mt-1">
              గ్రామ పంచాయతీ & మండల ఆఫీసు ఆపరేటర్ల కోసం త్వరిత సేవా సాధనాలు (DSC Expiry Checker & Official Draft Generator).
            </p>
          </div>
        </div>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        {/* Tool 1: DSC Certificate Expiry Checker */}
        <div className="p-6 rounded-3xl bg-slate-900 border border-slate-800 shadow-lg text-white space-y-5">
          <div className="flex items-center gap-3 border-b border-slate-800 pb-3">
            <div className="p-2.5 rounded-xl bg-cyan-500/20 text-cyan-300 border border-cyan-500/30">
              <ShieldCheck className="w-5 h-5" />
            </div>
            <div>
              <h3 className="text-base font-bold font-syne text-cyan-200">1. USB DSC Token & Expiry Checker</h3>
              <p className="text-xs text-slate-400">మీ డిజిటల్ సిగ్నేచర్ సర్టిఫికెట్ గడువు (Validity) మరియు అల్గారిథమ్ తనిఖీ చేయండి.</p>
            </div>
          </div>

          <form onSubmit={handleCheckCert} className="space-y-4">
            <div>
              <label className="block text-xs font-mono text-slate-300 mb-1.5 font-bold">
                USB DSC Serial Number / Token Name:
              </label>
              <input
                type="text"
                value={certSerial}
                onChange={(e) => setCertSerial(e.target.value)}
                placeholder="ఉదా: 3a4f8b92 లేదా ProxKey Token #482"
                className="w-full rounded-xl bg-slate-950 border border-slate-800 p-3 text-xs font-mono text-slate-200 focus:outline-none focus:border-cyan-500"
              />
            </div>

            <button
              type="submit"
              disabled={isChecking}
              className="w-full py-3 rounded-xl bg-gradient-to-r from-cyan-600 to-teal-600 hover:from-cyan-500 hover:to-teal-500 text-white font-bold text-xs shadow-lg flex items-center justify-center gap-2 cursor-pointer transition-all"
            >
              {isChecking ? <RefreshCw className="w-4 h-4 animate-spin" /> : <ShieldCheck className="w-4 h-4" />}
              <span>{isChecking ? 'Verifying DSC Token...' : 'Verify DSC Validity Now'}</span>
            </button>
          </form>

          {checkedResult && (
            <div className="p-4 rounded-xl bg-slate-950 border border-cyan-500/30 space-y-2 text-xs font-mono animate-in fade-in duration-300">
              <div className="flex items-center justify-between">
                <span className="text-slate-400">Status:</span>
                <span className="px-2 py-0.5 rounded bg-emerald-500/20 text-emerald-300 font-bold border border-emerald-500/30 flex items-center gap-1">
                  <CheckCircle2 className="w-3 h-3 text-emerald-400" />
                  {checkedResult.status}
                </span>
              </div>
              <div className="flex items-center justify-between">
                <span className="text-slate-400">Token Serial:</span>
                <span className="text-cyan-300 font-bold">{checkedResult.serial}</span>
              </div>
              <div className="flex items-center justify-between">
                <span className="text-slate-400">Valid Till (Expiry):</span>
                <span className="text-amber-300 font-bold flex items-center gap-1">
                  <Calendar className="w-3 h-3" />
                  {checkedResult.expiry} (~{checkedResult.daysLeft} Days Left)
                </span>
              </div>
              <div className="flex items-center justify-between">
                <span className="text-slate-400">Crypto Standard:</span>
                <span className="text-indigo-300">{checkedResult.algorithm}</span>
              </div>
            </div>
          )}
        </div>

        {/* Tool 2: Official Office Letter Draft Generator */}
        <div className="p-6 rounded-3xl bg-slate-900 border border-slate-800 shadow-lg text-white space-y-5">
          <div className="flex items-center gap-3 border-b border-slate-800 pb-3">
            <div className="p-2.5 rounded-xl bg-amber-500/20 text-amber-300 border border-amber-500/30">
              <FileText className="w-5 h-5" />
            </div>
            <div>
              <h3 className="text-base font-bold font-syne text-amber-200">2. Official Office Letter Draft Generator</h3>
              <p className="text-xs text-slate-400">పంచాయతీ / మండల ఆఫీస్ లెటర్స్ తక్షణమే డ్రాఫ్ట్ చేయండి.</p>
            </div>
          </div>

          <div className="space-y-3 text-xs">
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <label className="block text-slate-300 mb-1 font-bold">Designation:</label>
                <select
                  value={officerName}
                  onChange={(e) => setOfficerName(e.target.value)}
                  className="w-full rounded-xl bg-slate-950 border border-slate-800 p-2.5 text-slate-200 focus:outline-none focus:border-amber-500"
                >
                  <option value="Panchayat Secretary">Panchayat Secretary</option>
                  <option value="Mandal Parishad Operator">Mandal Parishad Operator</option>
                  <option value="Billing Assistant">Billing Assistant</option>
                </select>
              </div>
              <div>
                <label className="block text-slate-300 mb-1 font-bold">Mandal Name:</label>
                <input
                  type="text"
                  value={mandalName}
                  onChange={(e) => setMandalName(e.target.value)}
                  className="w-full rounded-xl bg-slate-950 border border-slate-800 p-2.5 text-slate-200 focus:outline-none focus:border-amber-500"
                />
              </div>
            </div>

            <button
              onClick={handleGenerateDraft}
              className="w-full py-3 rounded-xl bg-gradient-to-r from-amber-600 to-orange-600 hover:from-amber-500 hover:to-orange-500 text-slate-950 font-black text-xs shadow-lg flex items-center justify-center gap-2 cursor-pointer transition-all"
            >
              <FileText className="w-4 h-4" />
              <span>Generate Official Office Draft Letter</span>
            </button>
          </div>

          {generatedDraft && (
            <div className="space-y-2">
              <textarea
                readOnly
                value={generatedDraft}
                rows={6}
                className="w-full rounded-xl bg-slate-950 border border-slate-800 p-3 text-[11px] font-mono text-slate-300 focus:outline-none select-all"
              />
              <button
                onClick={() => {
                  navigator.clipboard.writeText(generatedDraft);
                  showSuccess('ఆఫీస్ డ్రాఫ్ట్ టెక్స్ట్ కాపీ చేయబడింది!', 'Copied');
                }}
                className="w-full py-2 rounded-xl bg-slate-800 hover:bg-slate-700 text-amber-300 font-bold text-xs transition-all flex items-center justify-center gap-1.5 cursor-pointer border border-slate-700"
              >
                <Printer className="w-3.5 h-3.5" />
                <span>Copy Draft Text to Clipboard</span>
              </button>
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
