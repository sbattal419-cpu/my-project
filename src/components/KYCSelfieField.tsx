import { KYC_SELFIE_TYPES } from '../lib/auth'
import { useLang } from '../context/LanguageContext'

export default function KYCSelfieField({ onChange, required, disabled }: {
  onChange: (file: File | null) => void
  required?: boolean
  disabled: boolean
}) {
  const { lang } = useLang()
  const ar = lang === 'ar'

  return (
    <label className="kyc-field-wrap">
      <span className="kyc-field-label">
        {ar
          ? 'التقط صورة سيلفي وأنت تحمل هويتك الشخصية بيدك. تأكد من ظهور وجهك والهوية بوضوح في الصورة.'
          : 'Take a selfie while holding your ID card in your hand. Make sure your face and ID card are both clearly visible.'}
        {!required && (ar ? ' (اختيارية الآن)' : ' (optional now)')}
      </span>
      <input className="kyc-field-input" type="file" accept={KYC_SELFIE_TYPES} capture="user"
        required={required} disabled={disabled} onChange={e => onChange(e.target.files?.[0] ?? null)} />
      <small className="kyc-field-label">
        {ar
          ? 'يراجع الموظف السيلفي مع صورة الهوية قبل السماح بتسجيل الحق. JPG أو PNG أو WebP حتى 10 ميغابايت.'
          : 'A reviewer compares the selfie with your ID before you can register a right. JPG, PNG, or WebP up to 10 MB.'}
      </small>
    </label>
  )
}
