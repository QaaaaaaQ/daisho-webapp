export const N = "#1a2744";
export const INP = { width:"100%", padding:"7px 9px", border:"1px solid #d1d5db", borderRadius:6, fontSize:13, fontFamily:"inherit", background:"#fff", color:"#111", outline:"none" };
export const SEL = { ...INP };

export function Btn({ children, onClick, variant="ghost", disabled, style={}, small }) {
  const V = { primary:{background:N,color:"#fff",border:"none"}, blue:{background:"#2563eb",color:"#fff",border:"none"}, red:{background:"#dc2626",color:"#fff",border:"none"}, green:{background:"#16a34a",color:"#fff",border:"none"}, ghost:{background:"#f3f4f6",color:"#111",border:"1px solid #e5e7eb"} };
  return <button onClick={onClick} disabled={disabled} style={{ padding:small?"4px 9px":"7px 13px", borderRadius:6, cursor:disabled?"not-allowed":"pointer", fontSize:small?11:13, fontFamily:"inherit", opacity:disabled?0.5:1, ...V[variant], ...style }}>{children}</button>;
}
export function Field({ label, children }) {
  return <div style={{ marginBottom:10 }}><label style={{ display:"block", fontSize:11, color:"#6b7280", fontWeight:500 }}><span style={{display:"block",marginBottom:4}}>{label}</span>{children}</label></div>;
}
export function Modal({ title, onClose, children, maxW=560, tall, footer, editor=false }) {
  return <div className="app-modal-overlay" onClick={e=>e.target===e.currentTarget&&onClose()} style={{ position:"fixed", inset:0, background:"rgba(0,0,0,0.5)", display:"flex", alignItems:"center", justifyContent:"center", zIndex:300, padding:12 }}>
    <div className={editor?"app-modal sales-editor":"app-modal"} style={{ background:"#fff", borderRadius:12, width:"100%", maxWidth:maxW, maxHeight:tall?"96vh":"90vh", overflow:"auto", boxShadow:"0 20px 60px rgba(0,0,0,0.3)" }}>
      <div style={{ display:"flex", justifyContent:"space-between", alignItems:"center", padding:"12px 18px", borderBottom:"1px solid #f0f0f0", position:"sticky", top:0, background:"#fff", zIndex:1 }}>
        <span style={{ fontWeight:600, fontSize:15 }}>{title}</span>
        <button onClick={onClose} style={{ background:"none", border:"none", cursor:"pointer", fontSize:22, color:"#9ca3af", lineHeight:1 }}>×</button>
      </div>
      <div className={editor?"sales-editor-content":undefined} style={{ padding:16 }}>{children}</div>
      {footer&&<footer className="sales-editor-footer">{footer}</footer>}
    </div>
  </div>;
}
