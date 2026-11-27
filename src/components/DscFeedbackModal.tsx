import React, { useState } from 'react';
import { 
  Star, 
  MessageSquareHeart, 
  ShieldCheck, 
  Send, 
  X, 
  CheckCircle2, 
  Sparkles,
  AlertCircle,
  Clock
} from 'lucide-react';
import { useToast } from './Toast';

interface DscFeedbackModalProps {
  isOpen: boolean;
  onClose: () => void;
  operatorName?: string;
  district?: string;
  mandal?: string;
  state?: string;
  testedTokenName?: string;
}

export const DscFeedbackModal: React.FC<DscFeedbackModalProps> = ({
  isOpen,
  onClose,
  operatorName = '',
  district = '',
  mandal = '',
  state = 'Telangana',
  testedTokenName = ''
}) => {
  const { showSuccess, showError, showInfo } = useToast();

  // STRICT REQUIREMENT: No default selections in feedback form
  const [rating, setRating] = useState<number>(0);
  const [hoverRating, setHoverRating] = useState<number>(0);
  const [experienceTag, setExperienceTag] = useState<string>('');
  const [comments, setComments] = useState<string>('');
  const [contactNumber, setContactNumber] = useState<string>('');
  const [isSubmitting, setIsSubmitting] = useState<boolean>(false);
  const [touched, setTouched] = useState<boolean>(false);

  if (!isOpen) return null;

  // Validation: Rating selected, experience selected, comments at least 5 chars
  const isFormValid = 
    rating > 0 && 
    experienceTag.trim().length > 0 && 
    comments.trim().length >= 5;

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setTouched(true);

    if (!isFormValid) {
      showError('దయచేసి స్టార్ రేటింగ్, అనుభవం మరియు కనీసం 5 అక్షరాల అభిప్రాయం రాయండి.', 'Incomplete Feedback');
      return;
    }

    setIsSubmitting(true);

    const payload = {
      category: 'DSC Token Run Feedback',
      rating,
      ratingStars: '⭐'.repeat(rating),
      operatorName: operatorName.trim() || 'Panchayat Operator',
      officeLocation: `${mandal ? mandal + ' Mandal, ' : ''}${district ? district + ' Dist, ' : ''}${state}`,
      experienceQuality: experienceTag,
      comments: comments.trim(),
      contactPhone: contactNumber.trim(),
      testedTokenDetected: testedTokenName || 'Hardware DSC Token',
      state,
      timestamp: new Date().toISOString()
    };

    try {
      // 1. Send to feedback vault API
      await fetch('/api/feedback', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload)
      }).catch(() => {});

      // 2. Also send to central telemetry queue
      await fetch('/api/telemetry', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload)
      }).catch(() => {});

      // Record in localStorage so it acknowledges submission
      localStorage.setItem('evedhika_dsc_feedback_completed', 'true');
      localStorage.setItem('evedhika_dsc_feedback_timestamp', new Date().toISOString());
      localStorage.removeItem('evedhika_dsc_feedback_remind_at');

      showSuccess('మీ అమూల్యమైన ఫీడ్‌బ్యాక్ విజయవంతంగా నమోదైంది. ధన్యవాదాలు!', 'Feedback Submitted');
      onClose();
    } catch {
      showSuccess('ఫీడ్‌బ్యాక్ సేవ్ అయింది. ధన్యవాదాలు!', 'Feedback Saved');
      onClose();
    } finally {
      setIsSubmitting(false);
    }
  };

  // 30 Minutes Remind Later Handler
  const handleRemindLater = () => {
    const remindAt = Date.now() + 30 * 60 * 1000; // 30 minutes in milliseconds
    localStorage.setItem('evedhika_dsc_feedback_remind_at', String(remindAt));
    showInfo('సరే! 30 నిమిషాల తర్వాత మళ్లీ గుర్తుచేస్తాం.', 'Remind Later (30 Min)');
    onClose();
  };

  const experienceOptions = [
    { label: '🌟 Smooth & Instant (ఎలాంటి ఎర్రర్ లేకుండా సైన్ అయింది)', value: 'SMOOTH_INSTANT' },
    { label: '⚡ Fast Recognition (టోకెన్ వెంటనే డిటెక్ట్ అయింది)', value: 'FAST_RECOGNITION' },
    { label: '🔄 Re-scan Needed (ఒకసారి రీ-స్కాన్ చేశాక పనిచేసింది)', value: 'RESCAN_NEEDED' },
    { label: '⚠️ Encountered Issue (ఎర్రర్ వచ్చింది / సపోర్ట్ కావాలి)', value: 'ISSUE_REPORTED' }
  ];

  return (
    <div className="fixed inset-0 z-[200] flex items-center justify-center bg-slate-950/90 backdrop-blur-xl p-4 overflow-y-auto animate-in fade-in duration-200">
      <div className="relative w-full max-w-xl bg-[#0D1322] border border-slate-800 rounded-3xl shadow-[0_25px_80px_rgba(0,0,0,0.85)] p-6 sm:p-8 text-slate-100 my-6">
        
        {/* Ambient Glow */}
        <div className="absolute top-0 right-0 w-64 h-64 bg-amber-500/10 rounded-full blur-3xl pointer-events-none" />
        <div className="absolute bottom-0 left-0 w-64 h-64 bg-cyan-500/10 rounded-full blur-3xl pointer-events-none" />

        {/* Header */}
        <div className="relative z-10 flex items-start justify-between pb-4 border-b border-slate-800">
          <div className="flex items-center gap-3">
            <div className="w-12 h-12 rounded-2xl bg-gradient-to-br from-amber-500 to-orange-600 flex items-center justify-center text-white shadow-lg shadow-amber-500/25 shrink-0">
              <MessageSquareHeart className="w-6 h-6" />
            </div>
            <div>
              <div className="flex items-center gap-2">
                <h3 className="text-lg font-black text-white font-syne">
                  DSC Token Run Feedback
                </h3>
                <span className="px-2 py-0.5 rounded text-[10px] font-bold bg-amber-950 text-amber-300 border border-amber-700/60 font-mono">
                  AUTHENTIC RATING
                </span>
              </div>
              <p className="text-xs text-slate-400 mt-0.5">
                మీ కంప్యూటర్‌లో ఒరిజినల్ DSK రన్ చేశాక మీ అనుభవాన్ని తెలియజేయండి
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={handleRemindLater}
            className="p-1.5 rounded-xl bg-slate-900 hover:bg-slate-800 text-slate-400 hover:text-white transition-colors cursor-pointer"
            title="30 నిమిషాల తర్వాత గుర్తుచేయి"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Form Body */}
        <form onSubmit={handleSubmit} className="relative z-10 space-y-4 pt-5 text-xs">
          
          {/* Star Rating Section (NO DEFAULT VALUES - 0 by default) */}
          <div className="p-4 rounded-2xl bg-slate-900/80 border border-slate-800 text-center space-y-2">
            <label className="block text-slate-300 font-bold text-xs">
              మీ అనుభవానికి రేటింగ్ ఇవ్వండి (1 నుండి 5 స్టార్స్) <span className="text-rose-400">*</span>
            </label>
            <div className="flex items-center justify-center gap-2 pt-1">
              {[1, 2, 3, 4, 5].map((starIndex) => {
                const isFilled = (hoverRating || rating) >= starIndex;
                return (
                  <button
                    key={starIndex}
                    type="button"
                    onClick={() => setRating(starIndex)}
                    onMouseEnter={() => setHoverRating(starIndex)}
                    onMouseLeave={() => setHoverRating(0)}
                    className="p-1.5 transition-transform hover:scale-125 focus:outline-none cursor-pointer"
                  >
                    <Star
                      className={`w-8 h-8 transition-colors ${
                        isFilled
                          ? 'fill-amber-400 text-amber-400 drop-shadow-[0_0_8px_rgba(251,191,36,0.5)]'
                          : 'fill-transparent text-slate-600 hover:text-slate-400'
                      }`}
                    />
                  </button>
                );
              })}
            </div>
            <div className="text-[11px] font-mono text-slate-400">
              {rating === 0 ? (
                <span className="text-slate-500 italic">స్టార్‌పై క్లిక్ చేసి రేటింగ్ ఎంచుకోండి (రేటింగ్ ఇంకా ఎంచుకోలేదు)</span>
              ) : rating === 5 ? (
                <span className="text-emerald-400 font-bold">⭐⭐⭐⭐⭐ 5/5 — అద్భుతం! చాలా స్మూత్‌గా పనిచేసింది!</span>
              ) : rating === 4 ? (
                <span className="text-teal-400 font-bold">⭐⭐⭐⭐ 4/5 — బాగుంది, ఎలాంటి ఇబ్బంది రాలేదు.</span>
              ) : rating === 3 ? (
                <span className="text-amber-400 font-bold">⭐⭐⭐ 3/5 — సగటుగా ఉంది (Average).</span>
              ) : rating === 2 ? (
                <span className="text-orange-400 font-bold">⭐⭐ 2/5 — కొద్దిగా ఇబ్బంది పడ్డాను.</span>
              ) : (
                <span className="text-rose-400 font-bold">⭐ 1/5 — సమస్య వచ్చింది (Need Support).</span>
              )}
            </div>
          </div>

          {/* Experience Feeling (NO DEFAULT - empty by default) */}
          <div>
            <label className="block text-slate-300 font-bold mb-1.5">
              సిగ్నేచర్ మరియు పోర్టల్ రన్ అనుభవం <span className="text-rose-400">*</span>
            </label>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
              {experienceOptions.map((opt) => {
                const isSelected = experienceTag === opt.value;
                return (
                  <button
                    key={opt.value}
                    type="button"
                    onClick={() => setExperienceTag(opt.value)}
                    className={`p-2.5 rounded-xl border text-left transition-all cursor-pointer flex items-center gap-2 ${
                      isSelected
                        ? 'bg-amber-950/80 border-amber-500/80 text-amber-200 shadow-sm'
                        : 'bg-slate-900/60 border-slate-800 text-slate-400 hover:border-slate-700'
                    }`}
                  >
                    <div className={`w-3.5 h-3.5 rounded-full border flex items-center justify-center shrink-0 ${
                      isSelected ? 'border-amber-400 bg-amber-400' : 'border-slate-600'
                    }`}>
                      {isSelected && <div className="w-1.5 h-1.5 rounded-full bg-slate-950" />}
                    </div>
                    <span className="text-[11px] font-medium leading-tight">{opt.label}</span>
                  </button>
                );
              })}
            </div>
          </div>

          {/* User Feedback / Remarks (NO DEFAULT - empty string) */}
          <div>
            <label className="block text-slate-300 font-bold mb-1.5 flex items-center justify-between">
              <span>మీ అభిప్రాయం / సూచనలు (Comments / Feedback) <span className="text-rose-400">*</span></span>
              <span className="text-[10px] font-mono text-slate-500">కనీసం 5 అక్షరాలు</span>
            </label>
            <textarea
              rows={3}
              value={comments}
              onChange={(e) => setComments(e.target.value)}
              placeholder="మీ DSK సైనింగ్ అనుభవం ఎలా ఉంది? ఏదైనా ఎర్రర్ వచ్చిందా లేక వెంటనే అయ్యిందా రాయండి..."
              className="w-full px-3.5 py-2.5 rounded-xl bg-slate-950 border border-slate-700/80 text-white placeholder-slate-500 font-medium outline-none focus:border-amber-500 transition-all resize-none"
            />
          </div>

          {/* Optional Phone Number for Support callback */}
          <div>
            <label className="block text-slate-400 font-semibold mb-1">
              సంప్రదించాల్సిన ఫోన్ నంబర్ (ఐచ్ఛికం / Optional)
            </label>
            <input
              type="text"
              value={contactNumber}
              onChange={(e) => setContactNumber(e.target.value)}
              placeholder="e.g. 9876543210 (ఏదైనా సహాయం కావాలంటే)"
              className="w-full px-3.5 py-2.5 rounded-xl bg-slate-950 border border-slate-800 text-white placeholder-slate-600 font-medium outline-none focus:border-amber-500 text-xs"
            />
          </div>

          {/* Validation Notice if button disabled */}
          {touched && !isFormValid && (
            <div className="p-2.5 rounded-xl bg-rose-950/80 border border-rose-500/60 text-[11px] text-rose-300 flex items-center gap-2 font-medium">
              <AlertCircle className="w-4 h-4 shrink-0 text-rose-400" />
              <span>దయచేసి స్టార్ రేటింగ్, అనుభవం మరియు కనీసం 5 అక్షరాల కామెంట్ రాయండి.</span>
            </div>
          )}

          {/* Submit Actions */}
          <div className="flex items-center justify-between pt-2">
            <button
              type="button"
              onClick={handleRemindLater}
              className="px-4 py-2.5 rounded-xl bg-slate-900 hover:bg-slate-800 text-slate-400 hover:text-slate-200 transition-colors cursor-pointer text-xs font-semibold flex items-center gap-1.5"
            >
              <Clock className="w-3.5 h-3.5 text-amber-400" />
              <span>తర్వాత ఇస్తాను (30 నిమిషాల తర్వాత)</span>
            </button>

            <button
              type="submit"
              disabled={isSubmitting || !isFormValid}
              className={`px-6 py-2.5 rounded-xl font-bold text-xs flex items-center gap-2 shadow-lg transition-all ${
                isFormValid && !isSubmitting
                  ? 'bg-gradient-to-r from-amber-500 to-orange-500 hover:from-amber-400 hover:to-orange-400 text-slate-950 shadow-amber-500/20 active:scale-95 cursor-pointer'
                  : 'bg-slate-800 text-slate-500 border border-slate-700/60 cursor-not-allowed opacity-60'
              }`}
            >
              <Send className="w-4 h-4" />
              <span>{isSubmitting ? 'సమర్పిస్తున్నాం...' : 'సబ్మిట్ చేయండి (Submit Feedback)'}</span>
            </button>
          </div>
        </form>
      </div>
    </div>
  );
};
