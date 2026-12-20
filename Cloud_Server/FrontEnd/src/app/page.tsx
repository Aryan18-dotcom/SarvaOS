import Link from "next/link";
export default function Home() {
  return <main style={{maxWidth:1040,margin:"auto",padding:"80px 24px"}}>
    <div className="brand" style={{padding:0}}>sarva<span>OS</span></div>
    <section style={{maxWidth:650,marginTop:100}}>
      <div className="eyebrow">RESTAURANT OPERATING SYSTEM</div>
      <h1 style={{fontSize:52,lineHeight:1.08,letterSpacing:-2,margin:"18px 0"}}>Run your restaurant.<br/><span style={{color:"#315c55"}}>Not your software.</span></h1>
      <p className="muted" style={{fontSize:16,lineHeight:1.8,maxWidth:520}}>A calmer way to manage restaurant operations. One connected platform for owners and the teams behind SarvaOS.</p>
      <div className="row" style={{marginTop:28,flexWrap:"wrap"}}><Link className="btn" href="/owner/login">Owner portal</Link><Link className="btn secondary" href="/admin/login">Administrator login</Link></div>
    </section>
  </main>;
}
