"""Offline UI regression. Run QA_PAYMENTS=1 QA_MOCK_PDF=1 node scripts/qa/bundle-ui.mjs first."""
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
    payments=[dict(id='P',payment_date='2026-12-13',payer='甲商店',amount=100000,reference='test',
        payment_allocations=[dict(id='a1',amount=60000,documents=dict(doc_no='A1',customer='甲商店')),
                             dict(id='a2',amount=30000,documents=dict(doc_no='A2',customer='甲商店'))])])
docs[0].update(inventory_mode='reserve',stock_managed=False)
docs.append({**docs[2],'id':'void','doc_no':'VOID','voided_at':'2026-12-12'})

with sync_playwright() as driver:
    browser=driver.chromium.launch(executable_path=os.environ.get('CHROMIUM_PATH'),headless=True)
    page=browser.new_page(viewport={'width':1280,'height':850})
    errors=[]
    page.on('pageerror',lambda error: errors.append(str(error)))
    dialogs=[]
    def on_dialog(d):
        dialogs.append(d.message)
        if len(dialogs)==2:
            d.accept()
        else:
            d.dismiss()
    page.on('dialog',on_dialog)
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
    def download(name):
        with page.expect_download() as result:
            btn(name).click()
        path=result.value.path()
        assert path.read_bytes().count(bytes.fromhex('efbbbf'))==1
        with path.open(encoding='utf-8-sig',newline='') as f:
            return list(csv.reader(f))
    try:
        nav('在庫・入金連携')
        overview=download('入金一覧CSV（1件）')
        assert len(overview)==2 and overview[1][-3:]==['100000','90000','10000']
        detail=download('割当明細CSV（2件）')
        assert [r[-1] for r in detail[1:]]==['60000','30000'] and '入金額' not in detail[0]
        assert [r[1] for r in download('請求書明細CSV（2件）')[1:]]==['DOC-2','DOC-3']
        page.get_by_label('予約出庫方式の納品書',exact=True).select_option('0')
        reserve=btn('受注確定・在庫予約')
        ship=btn('出庫・予約引落し')
        retry=btn('最新データを再読込')
        for action,failure in [(reserve,'failHistory'),(ship,'failProducts')]:
            page.evaluate('(key)=>window.__fixtures[key]=true',failure)
            action.evaluate('(el)=>{el.click();el.click()}')
            retry.wait_for()
            assert reserve.is_disabled() and ship.is_disabled() and btn('入金一覧CSV（1件）').is_disabled()
            assert '再登録せず' in page.locator('.operations-fields').inner_text()
            page.evaluate('(key)=>window.__fixtures[key]=false',failure)
            retry.click()
            retry.wait_for(state='hidden')
            assert reserve.is_disabled()
        assert ship.is_disabled()
        page.get_by_label('入金',exact=True).select_option('P')
        page.get_by_label('請求書',exact=True).select_option('2')
        page.get_by_label('割当額',exact=True).fill('100')
        before=page.evaluate('window.__fixtures.paymentReads')
        page.evaluate('window.__fixtures.failPayments=true')
        btn('手動で割当・照合').click()
        retry.wait_for()
        assert page.evaluate('window.__fixtures.paymentReads')==before+1
        page.evaluate('window.__fixtures.failPayments=false')
        retry.click()
        assert download('入金一覧CSV（1件）')[1][-3:]==['100000','90100','9900']
        assert page.evaluate('window.__requests.map(r=>r.p_action)')==['reserve','ship','allocate']
        for w in [320,390,768,1280]:
            page.set_viewport_size({'width':w,'height':844})
            assert page.locator('.operations-view').evaluate('(el)=>el.scrollWidth<=el.clientWidth+1'), w
        nav('請求・発行履歴')
        btn('出力').click()
        btn('今月').click()
        name='請求書PCA（45列）'
        rows=download(name)
        assert len(rows)==2 and all(len(r)==45 for r in rows)
        page.locator('.pca-log summary').click()
        assert '税込 ¥216' in page.locator('.pca-log').inner_text()
        btn(name).click()
        page.wait_for_function("document.querySelector('.pca-preview button:disabled')===null")
        assert len(dialogs)==1 and '同じ内容' in dialogs[0]
        assert page.locator('.pca-log>div').count()==1
        assert download(name)==rows
        assert len(dialogs)==2 and page.locator('.pca-log>div').count()==2
        assert not errors,errors
        print('PASS: CSV totals, invoices, read-only retries, mobile widths and PCA re-download')
    except Exception:
        print(errors,dialogs,page.locator('body').inner_text()[-1100:])
        raise
    finally:
        browser.close()
