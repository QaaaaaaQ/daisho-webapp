"""Offline workflow tests. Run QA_MOCK_PDF=1 node scripts/qa/bundle-ui.mjs first."""
from pathlib import Path
import csv, os
from playwright.sync_api import sync_playwright

out = Path(__file__).resolve().parents[2] / 'tmp/qa'
item = dict(productId='p', name='トラフグ', origin='長崎', unit='kg', qty=1, price=100, amount=100, taxRate=8, taxIncluded=False)
docs = [dict(id=str(i), doc_type=kind, doc_no=f'DOC-{i}', date='2026-12-12', customer=name, items=[item],
             amount=amount, created_at='2026-12-12', stock_managed=True)
        for i,(kind,name,amount) in enumerate([('納品書','甲商店',108),('納品書','甲商店',108),
            ('請求書','甲商店',108),('請求書','乙商店',108),('領収書','乙商店',110),('領収書','乙商店',108)])]
fixtures = dict(session={'user':{'id':'tester','email':'offline@example.invalid'}}, docs=docs,
    products=[dict(id='p',name='トラフグ',code='P-01',category='ふぐ類',price=100,stock=3,unit='kg',tax_rate=8)],
    customers=[dict(id='a',name='甲商店',code='001'),dict(id='b',name='乙商店',code='002')],
    failPayments=True,
    lots=[dict(id='L1',lot_code='TEST',product_id='p',products=dict(name='トラフグ'),
               on_hand_kg=2,on_hand_cases=1,reserved_kg=0,reserved_cases=0,expires_on='2026-12-01')],
    events=[dict(id=str(i),actor_email=name,event_type='saved',doc_type='納品書',created_at='2026-12-20T00:00:00Z')
            for i,name in enumerate(['b@example.invalid','a@example.invalid'])])
fixtures['products'] += [dict(id='q',name='白子',code='Q',stock=3,unit='kg'),dict(id='r',name='蛤',code='R',stock=-1,unit='kg')]
docs[0]['date']='2026-11-10'
docs.extend([{**docs[1],'id':'other','doc_no':'OTHER','customer':'乙商店'},
             {**docs[1],'id':'void','doc_no':'VOID','voided_at':'2026-12-12'},
             {**docs[1],'id':'paid','doc_no':'PAID','customer':'乙商店','cash_paid_recorded_at':'2026-12-12'}])

with sync_playwright() as driver:
    browser=driver.chromium.launch(executable_path=os.environ.get('CHROMIUM_PATH'),headless=True)
    page=browser.new_page(viewport={'width':1280,'height':850})
    errors=[]
    page.on('pageerror',lambda error: errors.append(str(error)))
    page.on('dialog',lambda d:(errors.append(d.message),d.dismiss()))
    page.set_default_timeout(3500)
    page.clock.set_fixed_time('2026-12-25T03:00:00Z')
    # Supply an isolated origin for localStorage without any network access.
    page.route('**/*',lambda route: route.fulfill(status=200,content_type='text/html',body='<body></body>'))
    page.goto('https://daisho.invalid/')
    page.set_content('<body style="margin:0"><div id="root"></div></body>')
    page.evaluate('(d)=>{window.__fixtures=d;window.__requests=[]}',fixtures)
    page.add_style_tag(content=(out/'ui-test.css').read_text())
    page.add_script_tag(content=(out/'ui-test.js').read_text())
    def btn(name):
        return page.get_by_role('button',name=name,exact=True)
    def nav(name):
        page.locator('nav').get_by_role('button',name=name,exact=True).click()
    def widths(panel):
        for w in [320,390,768,1280]:
            page.set_viewport_size({'width':w,'height':844})
            assert page.evaluate('document.documentElement.scrollWidth<=innerWidth'),(panel,w)
            assert page.locator(panel).evaluate('(el)=>el.scrollWidth<=el.clientWidth+1'),(panel,w)
    def writes():
        return page.evaluate('window.__requests')
    try:
        nav('予約・入出庫')
        page.locator('.inventory-alerts summary').click()
        assert all(msg in page.locator('.inventory-alerts').inner_text() for msg in ['マイナス','賞味期限切れ','ロット合計'])
        assert '入金' not in page.locator('.operations-view').inner_text()
        assert page.evaluate('window.__fixtures.paymentReads||0')==0
        widths('.operations-view')
        nav('今日の業務')
        card=page.locator('.home-priority').filter(has_text='未請求の納品書')
        assert card.locator('strong').text_content()=='3件'
        card.click()
        widths('.unbilled-bar')
        btn('前月以前 1件').click()
        rows=page.locator('.history-table tbody tr')
        assert rows.count()==1 and 'DOC-0' in rows.first.inner_text()
        btn('前月以前 1件').click()
        page.get_by_label('取引先別の未請求').select_option('甲商店')
        btn('まとめて選択（2件）').click()
        assert page.locator('.history-table input:checked').count()==2
        btn('選択を終了').click()
        btn('全解除').click()
        rows.first.get_by_role('button',name='甲商店',exact=True).click()
        assert rows.count()==3
        assert not page.locator('.history-table tbody .history-amount strong button').count()
        rows.first.get_by_role('button',name='納品書',exact=True).click()
        assert rows.count()==2
        btn('日付').click()
        assert 'DOC-0' in rows.first.inner_text()
        btn('日付 ↑').click()
        assert 'DOC-1' in rows.first.inner_text()
        btn('全解除').click()
        btn('標準順').click()
        btn('出力').click()
        assert btn('納品書PDF').is_disabled()
        page.get_by_label('一括PDFの取引先').select_option('甲商店')
        widths('#history-export')
        btn('納品書PDF（2件）').click()
        btn('請求書PDF（1件）').click()
        assert [r['ids'] for r in writes()]==[['0','1'],['2']]
        with page.expect_download() as csv_file:
            btn('請求書明細CSV（2件）').click()
        with csv_file.value.path().open(encoding='utf-8-sig',newline='') as f:
            assert [r[1] for r in list(csv.reader(f))[1:]]==['DOC-2','DOC-3']
        nav('マスター・設定')
        btn('入力・エラー記録').click()
        page.locator('.events-table').get_by_role('button',name='担当者').click()
        assert 'a@example' in page.locator('.events-table tbody tr').first.inner_text()
        btn('a@example.invalid').click()
        assert page.locator('.events-table tbody tr').count()==1
        nav('月末棚卸')
        page.get_by_label('表示対象').select_option('pending')
        widths('.stocktake')
        fields=page.locator('.take-row input')
        assert fields.count()==2
        fields.first.fill('－１')
        assert btn('差異を確認').is_disabled()
        fields.first.fill('０')
        fields.first.press('Enter')
        assert fields.count()==1 and fields.first.evaluate('(el)=>el===document.activeElement')
        fields.first.fill('3')
        fields.first.press('Enter')
        btn('差異を確認').click()
        assert page.locator('.take-row:not(.take-head)').count()==1
        btn('1件を一括調整').evaluate('(el)=>{el.click();el.click()}')
        page.locator('.take-ok').wait_for()
        assert [r['p_action'] for r in writes()]==['batchPdf','batchPdf','stocktake']
        assert writes()[-1]['rows'][0]['actual']==0 and writes()[-1]['rows'][0]['id']=='r'
        assert not errors,errors
        print('PASS: hidden payments, alerts, unbilled groups, filters, PDF/CSV selection, stocktake')
    except Exception:
        print(errors,page.locator('body').inner_text()[-1000:])
        raise
    finally:
        browser.close()
