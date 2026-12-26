import {DocumentDownloads} from './SalesTools.jsx';
import {PcaExportPreview} from './PcaExportPreview.jsx';
import {DateShortcuts} from './DateShortcuts.jsx';

export function HistoryExportPanel({userId,documents,co,downloadAllBillingDetails,previewMode,loading,batchBusy,loadError,batchResult,count,bulkDownloading,
  pcaFromMonth,pcaToMonth,setPcaFromMonth,setPcaToMonth,clearCheck,history,customers,products,announce}) {
  return <section id="history-export" className="history-export" aria-label="書類データの出力">
        <div className="history-export-section">
          <strong>明細CSV（一覧の絞り込みを適用）</strong>
          <button type="button" className="workspace-button" onClick={downloadAllBillingDetails}
            disabled={previewMode||loading||batchBusy||!!loadError||!!batchResult?.history||!count||bulkDownloading}>
            {bulkDownloading?"CSV作成中…":`請求書・領収書（${count}件）`}
          </button>
        </div>
        <DocumentDownloads masters={customers} {...{documents,co,announce}}
          disabled={previewMode||loading||batchBusy||!!loadError||!!batchResult?.history||bulkDownloading}/>
        <div className="history-export-section">
          <strong>PCA仕訳（指定期間・読込済みの全取引先）</strong>
          <DateShortcuts months from={pcaFromMonth} to={pcaToMonth} onChange={({from,to})=>{setPcaFromMonth(from);setPcaToMonth(to);clearCheck();}}/>
          <div className="history-export-period">
            <input aria-label="PCA売上出力の開始月" className="workspace-input" type="month" value={pcaFromMonth} onChange={e=>{setPcaFromMonth(e.target.value);clearCheck();}}/>
            <span>〜</span>
            <input aria-label="PCA売上出力の終了月" className="workspace-input" type="month" value={pcaToMonth} onChange={e=>{setPcaToMonth(e.target.value);clearCheck();}}/>
          </div>
          <p>一覧の絞り込みは反映されません。請求書は明細日付、領収書は書類日付が対象です。</p>
          {previewMode ? <p>スタッフ画面の確認中は出力できません。</p>
            : loading || loadError || batchResult?.history || batchBusy
              ? <p role="status">{loading||batchBusy?'更新中…':'最新の発行履歴を再読込してください。'}</p>
              : <PcaExportPreview key={userId} userId={userId} history={history} customers={customers} products={products}
                  from={pcaFromMonth} to={pcaToMonth} announce={announce}/>}
        </div>
      </section>;
}
