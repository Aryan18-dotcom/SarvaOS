"use client";
import { useEffect, useState } from "react"; import PortalShell from "@/components/PortalShell"; import { api } from "@/lib/api";
export default function Branches() {
    const [items, setItems] = useState<any[]>([]); const [error, setError] = useState(""); useEffect(() => { const t = sessionStorage.getItem("sarva_admin_access"); if (!t) { location.href = "/admin/login"; return; } api<any[]>("/admin/branches", {}, t).then(setItems).catch(e => setError(e.message)) }, []);
    return <PortalShell type="admin"><div className="topbar"><div><div className="eyebrow">NETWORK</div><h1 className="page-title">Branches</h1></div></div>{error && <div className="notice">{error}</div>}<div className="panel table-wrap"><table><thead><tr><th>Branch</th><th>Code</th><th>Restaurant</th><th>Status</th></tr></thead><tbody>{items.map(x => <tr key={x._id}><td>{x.name}</td><td>{x.code}</td><td>{x.restaurant?.name}</td><td><span className="pill">{x.status}</span></td></tr>)}</tbody></table></div></PortalShell>
}
