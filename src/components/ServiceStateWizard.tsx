import React, { useState } from 'react';
import { 
  Shield, 
  Settings, 
  CheckCircle2, 
  ArrowRight, 
  ArrowLeft, 
  Laptop, 
  Building2, 
  UserCheck, 
  MapPin, 
  Sparkles,
  Layers,
  FileCheck2,
  AlertTriangle,
  Lock,
  BadgeAlert,
  X
} from 'lucide-react';
import { EVedhikaLogo } from './EVedhikaLogo';
import { TS_MANDALS_BY_DISTRICT, AP_MANDALS_BY_DISTRICT } from '../data/mandalCatalog';

export type ServiceRequirement = 'UBD_ONLY' | 'PFMS_ONLY' | 'UBD_AND_PFMS';
export type SelectedState = 'Telangana' | 'Andhra Pradesh';

export interface SetupRegistrationData {
  serviceRequirement: ServiceRequirement;
  state: SelectedState;
  district: string;
  mandal: string;
  customMandal?: string;
  designation: '🏛️ Panchayat Secretary' | '💻 e-Panchayath Operator';
  userName: string;
}

interface ServiceStateWizardProps {
  onComplete: (data: SetupRegistrationData) => void;
  onClose?: () => void;
}

const TELANGANA_DISTRICTS = [
  "Mancherial", "Khammam", "Suryapet", "Nalgonda", "Warangal", "Hanumakonda",
  "Karimnagar", "Nizamabad", "Adilabad", "Bhadradri Kothagudem", "Jagtial",
  "Jangaon", "Jayashankar Bhupalpally", "Jogulamba Gadwal", "Kamareddy",
  "Kumuram Bheem Asifabad", "Mahabubabad", "Mahabubnagar", "Medak",
  "Medchal-Malkajgiri", "Mulugu", "Nagarkurnool", "Narayanpet", "Nirmal",
  "Peddapalli", "Rajanna Sircilla", "Rangareddy", "Sangareddy", "Siddipet",
  "Vikarabad", "Wanaparthy", "Yadadri Bhuvanagiri", "Hyderabad"
];

const ANDHRA_DISTRICTS = [
  "Visakhapatnam", "NTR Vijayawada", "Guntur", "YSR Kadapa", "Kurnool",
  "Anantapuramu", "Chittoor", "Tirupati", "SPSR Nellore", "Prakasam",
  "Kakinada", "East Godavari", "West Godavari", "Eluru", "Krishna",
  "Srikakulam", "Vizianagaram", "Bapatla", "Palnadu", "Nandyal",
  "Sri Sathya Sai", "Annamayya", "Konaseema", "Anakapalli",
  "Alluri Sitharama Raju", "Parvathipuram Manyam"
];

export const ServiceStateWizard: React.FC<ServiceStateWizardProps> = ({ onComplete, onClose }) => {
  const [step, setStep] = useState<1 | 2 | 3>(1);

  const [selectedService, setSelectedService] = useState<ServiceRequirement>('UBD_ONLY');
  const [selectedState, setSelectedState] = useState<SelectedState>('Telangana');
  const [selectedDistrict, setSelectedDistrict] = useState<string>('Mancherial');
  const [mandalName, setMandalName] = useState<string>('Mancherial');
  const [customMandalName, setCustomMandalName] = useState<string>('');
  const [designation, setDesignation] = useState<'🏛️ Panchayat Secretary' | '💻 e-Panchayath Operator'>('💻 e-Panchayath Operator');
  const [userName, setUserName] = useState<string>('');
  const [touched, setTouched] = useState<Record<string, boolean>>({});
  const [validationError, setValidationError] = useState<string>('');

  // Under Construction Alert State for PFMS options
  const [showUnderConstructionModal, setShowUnderConstructionModal] = useState<boolean>(false);
  const [attemptedService, setAttemptedService] = useState<string>('');

  const currentDistricts = selectedState === 'Telangana' ? TELANGANA_DISTRICTS : ANDHRA_DISTRICTS;
  const currentMandalsMap = selectedState === 'Telangana' ? TS_MANDALS_BY_DISTRICT : AP_MANDALS_BY_DISTRICT;
  const currentMandals = currentMandalsMap[selectedDistrict] || [];

  const handleServiceSelect = (service: ServiceRequirement) => {
    if (service === 'PFMS_ONLY' || service === 'UBD_AND_PFMS') {
      setAttemptedService(service === 'PFMS_ONLY' ? 'PFMS Softwares & Drivers' : 'UBD + PFMS Dual Setup');
      setShowUnderConstructionModal(true);
      return;
    }
    setSelectedService('UBD_ONLY');
    setStep(2);
  };

  const handleProceedAfterUnderConstruction = () => {
    setShowUnderConstructionModal(false);
    setSelectedService('UBD_ONLY');
    setStep(2);
  };

  const handleStateSelect = (state: SelectedState) => {
    setSelectedState(state);
    const initialDistrict = state === 'Telangana' ? 'Mancherial' : 'Visakhapatnam';
    setSelectedDistrict(initialDistrict);
    const initialMandals = (state === 'Telangana' ? TS_MANDALS_BY_DISTRICT : AP_MANDALS_BY_DISTRICT)[initialDistrict] || [];
    setMandalName(initialMandals[0] || initialDistrict);
    setCustomMandalName('');
    setStep(3);
  };

  const handleDistrictChange = (newDistrict: string) => {
    setSelectedDistrict(newDistrict);
    const mandals = currentMandalsMap[newDistrict] || [];
    setMandalName(mandals[0] || newDistrict);
    setCustomMandalName('');
  };

  // Strict Validation Rules: All fields must be non-empty and well-formed
  const finalMandal = mandalName === 'Other' ? customMandalName.trim() : mandalName.trim();
  const isDistrictValid = Boolean(selectedDistrict && selectedDistrict.trim());
  const isMandalValid = Boolean(finalMandal && finalMandal.length >= 2);
  const isUserNameValid = Boolean(userName.trim() && userName.trim().length >= 3);
  const isDesignationValid = Boolean(designation);

  const isFormComplete = isDistrictValid && isMandalValid && isUserNameValid && isDesignationValid;

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    setTouched({ district: true, mandal: true, userName: true, designation: true });

    if (!isDistrictValid) {
      setValidationError('Please select a valid District jurisdiction.');
      return;
    }
    if (!isMandalValid) {
      setValidationError(mandalName === 'Other' ? 'Please specify your Mandal name (min 2 characters).' : 'Please select your Mandal.');
      return;
    }
    if (!isUserNameValid) {
      setValidationError('Please enter your full Name (at least 3 characters).');
      return;
    }

    setValidationError('');

    const payload: SetupRegistrationData = {
      serviceRequirement: selectedService,
      state: selectedState,
      district: selectedDistrict,
      mandal: finalMandal,
      designation,
      userName: userName.trim()
    };

    try {
      localStorage.setItem('evedhika_configured_service', JSON.stringify(payload));
    } catch {}

    onComplete(payload);
  };

  return (
    <div className="fixed inset-0 z-[150] flex items-center justify-center bg-slate-950/95 backdrop-blur-2xl p-4 overflow-y-auto font-sans">
      <div className="relative w-full max-w-2xl bg-[#0B0F19] border border-slate-800/90 rounded-[28px] shadow-[0_25px_90px_rgba(0,0,0,0.8)] overflow-hidden p-6 sm:p-9 text-slate-100 my-8">
        
        {/* Glow Accent Ambient Light */}
        <div className="absolute top-0 right-0 w-80 h-80 bg-cyan-500/10 rounded-full blur-3xl pointer-events-none" />
        <div className="absolute bottom-0 left-0 w-80 h-80 bg-indigo-500/10 rounded-full blur-3xl pointer-events-none" />

        {/* Top Header */}
        <div className="relative z-10 flex items-center justify-between border-b border-slate-800/80 pb-5 mb-7">
          <div className="flex items-center gap-3.5">
            <div className="w-12 h-12 bg-gradient-to-br from-cyan-500 via-sky-600 to-indigo-600 rounded-2xl flex items-center justify-center shadow-lg shadow-cyan-500/25 shrink-0 ring-1 ring-white/10">
              <EVedhikaLogo size={26} color="white" />
            </div>
            <div>
              <div className="flex items-center gap-2">
                <h2 className="text-xl font-black tracking-tight text-white font-syne">
                  E-VEDHIKA SETUP WIZARD
                </h2>
                <span className="px-2.5 py-0.5 rounded-full text-[10px] font-mono font-bold bg-cyan-950/90 text-cyan-300 border border-cyan-800/80 uppercase tracking-wider">
                  Step {step} of 3
                </span>
              </div>
              <p className="text-xs text-slate-400 font-medium mt-0.5">
                Official Panchayat & Mandal Office Workstation Onboarding
              </p>
            </div>
          </div>

          <div className="flex items-center gap-2">
            <div className="hidden sm:flex items-center gap-1 text-[11px] font-mono text-cyan-300 bg-cyan-950/80 px-3 py-1.5 rounded-xl border border-cyan-800/80">
              <Sparkles className="w-3.5 h-3.5 text-cyan-400" />
              <span>PREVIEW MODE</span>
            </div>
            {onClose && (
              <button
                type="button"
                onClick={onClose}
                className="p-2 rounded-xl bg-slate-900 hover:bg-slate-800 text-slate-400 hover:text-white border border-slate-800 transition-colors cursor-pointer"
                title="Close Setup Wizard Preview"
                aria-label="Close Setup Wizard Preview"
              >
                <X size={18} />
              </button>
            )}
          </div>
        </div>

        {/* STEP 1: SERVICE REQUIREMENT */}
        {step === 1 && (
          <div className="space-y-6 animate-in fade-in duration-300 relative z-10">
            <div className="space-y-1.5 text-center">
              <span className="text-[10px] font-mono font-black uppercase tracking-widest text-cyan-400 bg-cyan-950/80 px-3 py-1 rounded-full border border-cyan-800/60 inline-block mb-1">
                Phase 1 • Software Configuration
              </span>
              <h3 className="text-xl font-black text-white tracking-tight">
                What service are you looking to configure?
              </h3>
              <p className="text-xs text-slate-400 max-w-lg mx-auto">
                Select your required departmental automation module to begin workstation policy mapping:
              </p>
            </div>

            <div className="grid grid-cols-1 gap-3.5 pt-1">
              {/* Option 1: UBD Only */}
              <button
                type="button"
                onClick={() => handleServiceSelect('UBD_ONLY')}
                className="w-full text-left p-5 rounded-2xl bg-slate-900/70 hover:bg-slate-850 border border-slate-800 hover:border-cyan-500/80 transition-all flex items-center justify-between group cursor-pointer shadow-lg hover:shadow-cyan-500/10"
              >
                <div className="flex items-center gap-4">
                  <div className="w-13 h-13 rounded-2xl bg-cyan-950/90 border border-cyan-700/60 text-cyan-400 flex items-center justify-center shrink-0 group-hover:scale-105 transition-transform shadow-md">
                    <FileCheck2 className="w-6 h-6" />
                  </div>
                  <div>
                    <div className="text-sm font-black text-white group-hover:text-cyan-300 transition-colors flex items-center gap-2">
                      <span>1. UBD SETTINGS & SOFTWARES</span>
                      <span className="px-2 py-0.5 rounded text-[9px] font-bold bg-emerald-500/20 text-emerald-400 border border-emerald-500/40 font-mono">
                        READY FOR DEPLOYMENT
                      </span>
                    </div>
                    <p className="text-xs text-slate-400 mt-1 leading-relaxed">
                      Unified Birth & Death Portal (Microsoft Edge IE Mode, ProxKey / HYP2003 DSC Token, ActiveX Shims & Zone 2 Enrolment)
                    </p>
                  </div>
                </div>
                <ArrowRight className="w-5 h-5 text-slate-600 group-hover:text-cyan-400 group-hover:translate-x-1 transition-all shrink-0 ml-2" />
              </button>

              {/* Option 2: PFMS Only */}
              <button
                type="button"
                onClick={() => handleServiceSelect('PFMS_ONLY')}
                className="w-full text-left p-5 rounded-2xl bg-slate-900/70 hover:bg-slate-850 border border-slate-800 hover:border-amber-500/70 transition-all flex items-center justify-between group cursor-pointer shadow-lg"
              >
                <div className="flex items-center gap-4">
                  <div className="w-13 h-13 rounded-2xl bg-amber-950/90 border border-amber-700/60 text-amber-400 flex items-center justify-center shrink-0 group-hover:scale-105 transition-transform shadow-md">
                    <Building2 className="w-6 h-6" />
                  </div>
                  <div>
                    <div className="text-sm font-black text-white group-hover:text-amber-300 transition-colors flex items-center gap-2">
                      <span>2. PFMS SOFTWARES</span>
                      <span className="px-2 py-0.5 rounded text-[9px] font-bold bg-amber-500/20 text-amber-400 border border-amber-500/40 font-mono">
                        UPCOMING • IN STAGING
                      </span>
                    </div>
                    <p className="text-xs text-slate-400 mt-1 leading-relaxed">
                      Public Financial Management System (Under Construction — auto-redirects to verified UBD Deployment)
                    </p>
                  </div>
                </div>
                <ArrowRight className="w-5 h-5 text-slate-600 group-hover:text-amber-400 group-hover:translate-x-1 transition-all shrink-0 ml-2" />
              </button>

              {/* Option 3: Both UBD + PFMS */}
              <button
                type="button"
                onClick={() => handleServiceSelect('UBD_AND_PFMS')}
                className="w-full text-left p-5 rounded-2xl bg-gradient-to-r from-slate-900/90 to-indigo-950/50 hover:from-slate-850 hover:to-indigo-900/50 border border-slate-800 hover:border-indigo-500/70 transition-all flex items-center justify-between group cursor-pointer shadow-lg"
              >
                <div className="flex items-center gap-4">
                  <div className="w-13 h-13 rounded-2xl bg-indigo-950/90 border border-indigo-700/60 text-indigo-300 flex items-center justify-center shrink-0 group-hover:scale-105 transition-transform shadow-md">
                    <Layers className="w-6 h-6" />
                  </div>
                  <div>
                    <div className="text-sm font-black text-white group-hover:text-indigo-300 transition-colors flex items-center gap-2">
                      <span>3. UBD + PFMS DUAL SUITE</span>
                      <span className="px-2 py-0.5 rounded text-[9px] font-bold bg-amber-500/20 text-amber-400 border border-amber-500/40 font-mono">
                        PFMS IN PROGRESS
                      </span>
                    </div>
                    <p className="text-xs text-slate-400 mt-1 leading-relaxed">
                      All-In-One Integrated Panchayat Suite (PFMS under staging — continues with verified UBD modules)
                    </p>
                  </div>
                </div>
                <ArrowRight className="w-5 h-5 text-slate-600 group-hover:text-indigo-400 group-hover:translate-x-1 transition-all shrink-0 ml-2" />
              </button>
            </div>
          </div>
        )}

        {/* STEP 2: STATE SELECTION */}
        {step === 2 && (
          <div className="space-y-6 animate-in fade-in duration-300 relative z-10">
            <div className="space-y-1.5 text-center">
              <span className="text-[10px] font-mono font-black uppercase tracking-widest text-cyan-400 bg-cyan-950/80 px-3 py-1 rounded-full border border-cyan-800/60 inline-block mb-1">
                Phase 2 • State Jurisdiction
              </span>
              <h3 className="text-xl font-black text-white tracking-tight">
                Where are you installing this software?
              </h3>
              <p className="text-xs text-slate-400 max-w-lg mx-auto">
                Select your State department jurisdiction to configure official workstation policies:
              </p>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 pt-2">
              {/* Telangana Option */}
              <button
                type="button"
                onClick={() => handleStateSelect('Telangana')}
                className="p-6 rounded-2xl bg-slate-900/80 hover:bg-slate-850 border-2 border-slate-800 hover:border-cyan-500 transition-all text-left group cursor-pointer flex flex-col justify-between h-48 shadow-xl"
              >
                <div>
                  <div className="flex items-center justify-between mb-4">
                    <span className="text-3xl font-black text-cyan-400 font-mono tracking-wider">TS</span>
                    <span className="text-[10px] font-bold uppercase tracking-wider text-cyan-300 bg-cyan-950/90 px-3 py-1 rounded-full border border-cyan-800 font-mono">
                      33 Districts
                    </span>
                  </div>
                  <h4 className="text-lg font-black text-white group-hover:text-cyan-300 transition-colors">
                    Telangana State
                  </h4>
                  <p className="text-xs text-slate-400 mt-1.5 leading-relaxed">
                    Grama Panchayat & Mandal Digital Infrastructure Workstations
                  </p>
                </div>
                <div className="flex items-center gap-1.5 text-xs text-cyan-400 font-bold font-mono pt-2">
                  <span>Enrol Workstation</span>
                  <ArrowRight className="w-4 h-4 group-hover:translate-x-1 transition-transform" />
                </div>
              </button>

              {/* Andhra Pradesh Option */}
              <button
                type="button"
                onClick={() => handleStateSelect('Andhra Pradesh')}
                className="p-6 rounded-2xl bg-slate-900/80 hover:bg-slate-850 border-2 border-slate-800 hover:border-indigo-500 transition-all text-left group cursor-pointer flex flex-col justify-between h-48 shadow-xl"
              >
                <div>
                  <div className="flex items-center justify-between mb-4">
                    <span className="text-3xl font-black text-indigo-400 font-mono tracking-wider">AP</span>
                    <span className="text-[10px] font-bold uppercase tracking-wider text-indigo-300 bg-indigo-950/90 px-3 py-1 rounded-full border border-indigo-800 font-mono">
                      26 Districts
                    </span>
                  </div>
                  <h4 className="text-lg font-black text-white group-hover:text-indigo-300 transition-colors">
                    Andhra Pradesh
                  </h4>
                  <p className="text-xs text-slate-400 mt-1.5 leading-relaxed">
                    Grama Ward Sachivalayam & Mandal Digital Workstations
                  </p>
                </div>
                <div className="flex items-center gap-1.5 text-xs text-indigo-400 font-bold font-mono pt-2">
                  <span>Enrol Workstation</span>
                  <ArrowRight className="w-4 h-4 group-hover:translate-x-1 transition-transform" />
                </div>
              </button>
            </div>

            <div className="flex justify-start pt-2">
              <button
                type="button"
                onClick={() => setStep(1)}
                className="px-4 py-2.5 rounded-xl bg-slate-800/80 hover:bg-slate-700 text-xs text-slate-300 font-medium flex items-center gap-2 transition-colors cursor-pointer border border-slate-700/60"
              >
                <ArrowLeft className="w-3.5 h-3.5" />
                <span>Back to Service Selection</span>
              </button>
            </div>
          </div>
        )}

        {/* STEP 3: DISTRICT, MANDAL, DESIGNATION & OPERATOR DETAILS */}
        {step === 3 && (
          <form onSubmit={handleSubmit} className="space-y-4 animate-in fade-in duration-300 relative z-10">
            <div className="space-y-1.5 text-center mb-5">
              <span className="text-[10px] font-mono font-black uppercase tracking-widest text-emerald-400 bg-emerald-950/80 px-3 py-1 rounded-full border border-emerald-800/60 inline-block mb-1">
                Phase 3 • Mandatory Workstation Association
              </span>
              <h3 className="text-xl font-black text-white tracking-tight">
                {selectedState} — Office & Operator Profile
              </h3>
              <p className="text-xs text-slate-400">
                All fields are strictly required to configure and bind this PC to your administrative unit.
              </p>
            </div>

            {validationError && (
              <div className="p-3.5 rounded-xl bg-rose-950/80 border border-rose-500/60 text-xs text-rose-200 flex items-center gap-2.5 shadow-md">
                <AlertTriangle className="w-4 h-4 shrink-0 text-rose-400" />
                <span className="font-medium">{validationError}</span>
              </div>
            )}

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 text-xs">
              {/* District Dropdown */}
              <div>
                <label className="block text-slate-300 font-bold mb-1.5 flex items-center justify-between">
                  <span>1. District <span className="text-rose-400">*</span></span>
                  <span className="text-[10px] font-mono text-slate-500">{currentDistricts.length} available</span>
                </label>
                <select
                  value={selectedDistrict}
                  onChange={(e) => handleDistrictChange(e.target.value)}
                  className="w-full px-3.5 py-2.5 rounded-xl bg-slate-950 border border-slate-700/80 text-white font-medium outline-none focus:border-cyan-500 focus:ring-1 focus:ring-cyan-500/40 transition-all cursor-pointer"
                >
                  {currentDistricts.map((d) => (
                    <option key={d} value={d}>
                      {d}
                    </option>
                  ))}
                </select>
              </div>

              {/* Mandal Dropdown */}
              <div>
                <label className="block text-slate-300 font-bold mb-1.5 flex items-center justify-between">
                  <span>2. Mandal <span className="text-rose-400">*</span></span>
                  <span className="text-[10px] font-mono text-slate-500">{currentMandals.length} mandals</span>
                </label>
                <select
                  value={mandalName}
                  onChange={(e) => {
                    setMandalName(e.target.value);
                    setValidationError('');
                  }}
                  className="w-full px-3.5 py-2.5 rounded-xl bg-slate-950 border border-slate-700/80 text-white font-medium outline-none focus:border-cyan-500 focus:ring-1 focus:ring-cyan-500/40 transition-all cursor-pointer"
                >
                  {currentMandals.map((m) => (
                    <option key={m} value={m}>
                      {m}
                    </option>
                  ))}
                  <option value="Other">Other (Enter Manually)</option>
                </select>
              </div>

              {/* If "Other" Mandal Selected, show custom text field */}
              {mandalName === 'Other' && (
                <div className="sm:col-span-2">
                  <label className="block text-slate-300 font-bold mb-1.5">
                    Specify Custom Mandal Name <span className="text-rose-400">*</span>
                  </label>
                  <input
                    type="text"
                    value={customMandalName}
                    onChange={(e) => {
                      setCustomMandalName(e.target.value);
                      setValidationError('');
                    }}
                    placeholder="Enter official Mandal name"
                    className="w-full px-3.5 py-2.5 rounded-xl bg-slate-950 border border-cyan-500/60 text-white font-medium outline-none focus:ring-2 focus:ring-cyan-500/30"
                  />
                </div>
              )}

              {/* Designation Dropdown */}
              <div>
                <label className="block text-slate-300 font-bold mb-1.5">
                  3. Designation <span className="text-rose-400">*</span>
                </label>
                <select
                  value={designation}
                  onChange={(e) => setDesignation(e.target.value as any)}
                  className="w-full px-3.5 py-2.5 rounded-xl bg-slate-950 border border-slate-700/80 text-white font-medium outline-none focus:border-cyan-500 focus:ring-1 focus:ring-cyan-500/40 transition-all cursor-pointer"
                >
                  <option value="💻 e-Panchayath Operator">💻 e-Panchayath Operator</option>
                  <option value="🏛️ Panchayat Secretary">🏛️ Panchayat Secretary (PS)</option>
                </select>
              </div>

              {/* Dynamic Name Field: Depends on Designation (Operator vs Panchayat Secretary / PS) */}
              <div>
                <label className="block text-slate-300 font-bold mb-1.5 transition-all">
                  {designation.includes('Secretary') ? (
                    <>
                      4. Panchayat Secretary (PS) Name <span className="text-rose-400">*</span>
                    </>
                  ) : (
                    <>
                      4. Operator Name <span className="text-rose-400">*</span>
                    </>
                  )}
                </label>
                <input
                  type="text"
                  value={userName}
                  onChange={(e) => {
                    setUserName(e.target.value);
                    setValidationError('');
                  }}
                  placeholder={
                    designation.includes('Secretary')
                      ? 'e.g. Suresh Rao (Panchayat Secretary)'
                      : 'e.g. Ramesh Kumar (Operator)'
                  }
                  className={`w-full px-3.5 py-2.5 rounded-xl bg-slate-950 border ${
                    touched.userName && !isUserNameValid ? 'border-rose-500' : 'border-slate-700/80'
                  } text-white font-medium outline-none focus:border-cyan-500 focus:ring-1 focus:ring-cyan-500/40 transition-all`}
                />
              </div>
            </div>

            {/* Selected Summary Pill */}
            <div className="p-4 rounded-2xl bg-slate-950/80 border border-slate-800 text-[11px] text-slate-300 flex flex-wrap items-center justify-between gap-2.5 mt-5 font-mono shadow-inner">
              <div className="flex items-center gap-2">
                <span className="w-2 h-2 rounded-full bg-cyan-400 animate-pulse" />
                <span className="text-slate-400">Jurisdiction Target:</span>{' '}
                <strong className="text-cyan-300">
                  {selectedService === 'UBD_ONLY' ? 'UBD Settings' : selectedService === 'PFMS_ONLY' ? 'PFMS Only' : 'UBD + PFMS'}
                </strong>{' '}
                • <span className="text-white">{selectedDistrict} ({selectedState})</span>
              </div>
              <span className={`px-2.5 py-1 rounded-md text-[10px] font-bold ${isFormComplete ? 'bg-emerald-950 text-emerald-300 border border-emerald-800' : 'bg-slate-900 text-slate-400 border border-slate-800'}`}>
                {isFormComplete ? '✓ FORM COMPLETE' : 'PENDING REQUIRED FIELDS'}
              </span>
            </div>

            {/* Form Actions */}
            <div className="flex items-center justify-between pt-4">
              <button
                type="button"
                onClick={() => setStep(2)}
                className="px-4 py-2.5 rounded-xl bg-slate-800/80 hover:bg-slate-700 text-xs text-slate-300 font-medium flex items-center gap-2 transition-colors cursor-pointer border border-slate-700/60"
              >
                <ArrowLeft className="w-3.5 h-3.5" />
                <span>Change State</span>
              </button>

              <button
                type="submit"
                disabled={!isFormComplete}
                className={`px-7 py-3 rounded-xl font-black text-xs shadow-xl flex items-center gap-2.5 transition-all ${
                  isFormComplete
                    ? 'bg-gradient-to-r from-cyan-500 to-emerald-500 hover:from-cyan-400 hover:to-emerald-400 text-slate-950 shadow-cyan-500/25 active:scale-95 cursor-pointer'
                    : 'bg-slate-800 text-slate-500 border border-slate-700/60 cursor-not-allowed opacity-60'
                }`}
              >
                <CheckCircle2 className="w-4 h-4" />
                <span>Save Profile & Launch Workstation</span>
              </button>
            </div>
          </form>
        )}

        {/* UNDER CONSTRUCTION MODAL FOR PFMS */}
        {showUnderConstructionModal && (
          <div className="fixed inset-0 z-[200] flex items-center justify-center bg-black/85 backdrop-blur-md p-4 animate-in fade-in duration-200">
            <div className="w-full max-w-md bg-slate-900 border border-amber-500/50 rounded-3xl p-6 sm:p-7 shadow-2xl text-center space-y-4">
              <div className="w-16 h-16 mx-auto rounded-2xl bg-amber-950/80 border border-amber-500/40 text-amber-400 flex items-center justify-center text-3xl shadow-lg shadow-amber-500/20">
                🚧
              </div>
              
              <div className="space-y-1.5">
                <span className="px-3 py-1 rounded-full text-[10px] font-black uppercase tracking-widest bg-amber-500/20 text-amber-300 border border-amber-500/40 font-mono">
                  Upcoming Module • Under Construction
                </span>
                <h3 className="text-lg font-black text-white mt-2">
                  {attemptedService} is Under Construction
                </h3>
                <p className="text-xs text-slate-300 leading-relaxed">
                  The PFMS (Public Financial Management System) automation engine is currently in staging and compliance verification. It will be officially released in the upcoming v1.2.0 update.
                </p>
              </div>

              <div className="p-3.5 rounded-2xl bg-slate-950/80 border border-slate-800 text-xs text-cyan-300 flex items-center gap-2.5 text-left">
                <span className="text-xl">💡</span>
                <div>
                  <strong className="block text-white font-bold">Automatic Workstation Redirect:</strong>
                  <span>You can seamlessly proceed with verified <strong>UBD Settings & Softwares</strong> installation.</span>
                </div>
              </div>

              <button
                type="button"
                onClick={handleProceedAfterUnderConstruction}
                className="w-full py-3.5 px-4 rounded-xl bg-gradient-to-r from-cyan-500 to-emerald-500 hover:from-cyan-400 hover:to-emerald-400 text-slate-950 font-black text-xs shadow-lg shadow-cyan-500/25 flex items-center justify-center gap-2 cursor-pointer transition-all active:scale-95"
              >
                <span>Continue with UBD Configuration</span>
                <ArrowRight className="w-4 h-4" />
              </button>
            </div>
          </div>
        )}

      </div>
    </div>
  );
};
