import type { ReactNode } from "react";
import { Check, ChevronDown } from "lucide-react";
import { DropdownMenu as Menu } from "radix-ui";
import { currencyCatalog, type CurrencyCode } from "../../../../shared/currency.ts";

type ChoiceProps = {
  label: string;
  id?: string;
  icon?: ReactNode;
  compact?: boolean;
  disabled?: boolean;
  value: string;
  options: [string, string][];
  onChange: (value: string) => void;
};

export function Choice({ label, id, value, options, disabled, icon, compact, onChange }: ChoiceProps) {
  const selected = options.find(([key]) => key === value)?.[1];
  return <Menu.Root>
    <Menu.Trigger type="button" id={id} disabled={disabled} className={icon ? "icon-button" : "choice-trigger"}
      aria-label={label} title={selected}>
      {icon ?? <><span>{compact ? value : selected}</span><ChevronDown size={15} /></>}
    </Menu.Trigger>
    <Menu.Portal>
      <Menu.Content className="choice-menu" sideOffset={5} collisionPadding={10} align={icon ? "end" : "start"}>
        <Menu.RadioGroup value={value} onValueChange={onChange} aria-label={label}>
          {options.map(([key, text]) => (
            <Menu.RadioItem key={key} value={key} textValue={text}>
              {text}<Menu.ItemIndicator><Check size={15} /></Menu.ItemIndicator>
            </Menu.RadioItem>
          ))}
        </Menu.RadioGroup>
      </Menu.Content>
    </Menu.Portal>
  </Menu.Root>;
}

export function CurrencyChoice({ value, onChange, compact }: { compact?: boolean; value: CurrencyCode; onChange: (code: CurrencyCode) => void }) {
  return <div className={compact ? "inline-currency" : "form-field"}>{!compact && <span>付款币种</span>}
    <Choice compact={compact} label="付款币种" value={value} onChange={code => onChange(code as CurrencyCode)}
      options={currencyCatalog.map(item => [item.code, item.code + " · " + item.label])} />
  </div>;
}
