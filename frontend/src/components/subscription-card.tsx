import { Pin, RefreshCw } from "lucide-react";
import { matchBrand } from "../../../shared/brands.ts";
import { billingProgress, type Subscription } from "@/lib/subscriptions";
import { darkFace, matches, price, statusText } from "@/lib/wallet";
import { ServiceLogo, initials } from "./service-logo";

export type CardProps = {
  item: Subscription;
  today: string;
  color: string;
  pinned: boolean;
  progress: boolean;
  pending: boolean;
};

export function cycleName(item: Subscription) {
  return item.cycle === "custom" ? item.customDays + " 天" : { monthly: "月", quarterly: "季", yearly: "年" }[item.cycle];
}

export function AutoRenewIcon() {
  return <span className="auto-renew" role="img" title="自动续费" aria-label="自动续费"><RefreshCw size={14} /></span>;
}

export function renewalStatus(item: Subscription, today: string, pending: boolean) {
  if (!item.autoRenew && matches(item, "临期", today)) return "待续费";
  return pending ? "待核对" : "";
}

export function ExpiryDate({item, today}: Pick<CardProps, "item" | "today">) {
  const [year, month, day] = item.endDate.split("-");
  return <time dateTime={item.endDate}>
    {year !== today.slice(0, 4) && <small>{year} 年 </small>}
    {Number(month)} 月 {Number(day)} 日
  </time>;
}

export function SubscriptionCard({ item, today, color, pinned, progress, pending, detail = false }: CardProps & {detail?: boolean}) {
  const brand = matchBrand(item.name);
  const period = billingProgress(item, today);
  const percent = period.current?.remaining ?? period.next?.remaining ?? 0;
  const amount = price(item.amount, item.currency);
  const action = renewalStatus(item, today, pending);
  const renewed = period.current && period.futurePeriods > 0 ? "已续 " + period.futurePeriods + " 期" : "";
  const status = statusText(item, today);
  return (
    <div className={"face " + (darkFace(color) ? "darkFace" : "lightFace")} style={{ backgroundColor: color }}>
      {brand ? (
        <img
          className="stamp"
          loading="lazy"
          alt=""
          key={brand.icon}
          src={brand.icon}
          onError={(event) => (event.currentTarget.hidden = true)}
        />
      ) : <b className="stamp monogram" aria-hidden="true">{initials(item.name)}</b>}
      <div className="identity">
        <div className="emblem">
          <ServiceLogo name={item.name} />
        </div>
        <div>
          <b title={item.name}>{item.name}</b>
          <span className="plan">{item.alias && <strong>{item.alias} · </strong>}{item.plan || item.category}</span>
          {item.endDate < today && <span className="peek-action">{item.endDate}{item.alias && " · " + item.alias}</span>}
          {action && <span className="peek-action renewal-status">{action}{item.alias && " · " + item.alias}</span>}
        </div>
      </div>
      <div className="status">
        {pinned && <Pin size={13} aria-label="已置顶" />}
        <b className={"peekPrice" + (amount.length > 9 ? " long-price" : "")}>
          {item.autoRenew && <AutoRenewIcon />}{amount}
        </b>
        <span className="expiry">{status}</span>
      </div>
      <div className="when">
        <b title={item.endDate}>
          {detail ? item.endDate : <ExpiryDate item={item} today={today} />}
        </b>
        {action ? <span className="renewal-status">{action}</span> : renewed && <span>{renewed}</span>}
      </div>
      <div className={"cost" + (amount.length > 9 ? " long-price" : "")}>
        <b>
          {item.autoRenew && <AutoRenewIcon />}
          {amount}
          <em> / {cycleName(item)}</em>
        </b>
      </div>
      {progress && (
        <div
          className="hair"
          role="meter"
          aria-label="本期剩余"
          aria-valuemin={0}
          aria-valuemax={100}
          aria-valuenow={percent}
        >
          <i style={{ width: percent + "%" }} />
        </div>
      )}
    </div>
  );
}
