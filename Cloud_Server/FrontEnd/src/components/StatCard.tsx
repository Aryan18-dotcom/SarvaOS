export default function StatCard({label,value,foot}:{label:string;value:string|number;foot?:string}) {
  return <div className="panel"><div className="stat-label">{label}</div><div className="stat-value">{value}</div><div className="stat-foot">{foot || "Live cloud records"}</div></div>;
}
