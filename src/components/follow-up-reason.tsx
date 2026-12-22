import { Input } from "./ui/input";

const USUAL_REASONS = ["Root canal review", "Crown placement", "Implant review", "Orthodontic adjustment", "Scaling follow-up", "Post-extraction check-up"];

/** Why a patient should be followed up: any wording, with the usual reasons to choose from. */
export function FollowUpReasonInput({ id, value, onChange, placeholder }: { id: string; value: string; onChange: (reason: string) => void; placeholder: string }) {
  return (
    <>
      <Input id={id} list={`${id}-usual`} value={value} onChange={(e) => onChange(e.target.value)} placeholder={placeholder} />
      <datalist id={`${id}-usual`}>
        {USUAL_REASONS.map((reason) => (
          <option key={reason} value={reason} />
        ))}
      </datalist>
    </>
  );
}
