"""Offline UI regression. Run QA_MOCK_PDF=1 node scripts/qa/bundle-ui.mjs first."""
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
    products=[dict(id='p',name='トラフグ',origin='長崎',code='P-01',category='ふぐ類',price=150,stock=3,unit='kg',tax_rate=8),
              dict(id='q',name='白子',origin='山口',code='P-02',category='ふぐ類',pendingReview=True,stock=0,unit='kg',tax_rate=8),
              dict(id='r',name='蛤',origin='長崎',code='P-03',category='蛤',stock=-1,unit='kg',tax_rate=8)],
    customers=[dict(id='a',name='甲商店',code='001'),dict(id='b',name='乙商店',code='002'),dict(id='c',name='丙水産',tel='078-123-0000')])

with sync_playwright() as driver:
    browser=driver.chromium.launch(executable_path=os.environ.get('CHROMIUM_PATH'),headless=True)
    page=browser.new_page(viewport={'width':1280,'height':850})
    errors=[]
    page.on('pageerror',lambda error: errors.append(str(error)))
    page.on('dialog',lambda d: (errors.append(d.message),d.dismiss()))
    page.set_default_timeout(3500)
    page.clock.set_fixed_time('2026-12-25T03:00:00Z')
    page.set_content('<body style="margin:0"><div id="root"></div></body>')
    page.evaluate('(d)=>{window.__fixtures=d;window.__requests=[]}',fixtures)
    page.add_style_tag(content=(out/'ui-test.css').read_text())
    page.add_script_tag(content=(out/'ui-test.js').read_text())
    def btn(name):
        return page.get_by_role('button',name=name,exact=True)
    def nav(name):
        page.locator('nav').get_by_role('button',name=name,exact=True).click()
    def widths(panel):
        for w in [390,360,320,768,1280]:
            page.set_viewport_size({'width':w,'height':844})
            assert page.evaluate('document.documentElement.scrollWidth<=innerWidth')
            assert page.locator(panel).evaluate('(el)=>el.scrollWidth<=el.clientWidth+1'), (panel,w)
            if w in [360,1280]:
                page.screenshot(path=out/f'{page.locator("h1").inner_text()}-{w}.png')
    def actions():
        return page.evaluate('window.__requests.map(r=>r.p_action)')
    try:
        nav('今日の業務')
        page.locator('.home-priority').first.wait_for()
        widths('.home-priorities')
        def priority(label):
            nav('今日の業務')
            card=page.locator('.home-priority').filter(has_text=label)
            assert card.locator('strong').inner_text().replace('\n','')=='1件'
            card.click()
        priority('商品登録要確認')
        assert page.get_by_label('要確認商品のみ').is_checked()
        assert page.locator('.product-table tbody tr').count()==1
        priority('顧客コード未設定')
        assert page.get_by_label('PCAコード未設定のみ').is_checked()
        assert page.locator('.customer-table tbody tr').count()==1
        priority('領収書 PCA要確認')
        assert btn('DOC-4 から新規作成').is_visible()
        assert page.locator('.quick-copy').count()==1
        btn('全解除').click()
        btn('詳細条件').click()
        page.get_by_label('開始日',exact=True).fill('2026-12-12')
        page.get_by_label('税込金額・下限').fill('109')
        page.get_by_label('確認事項').select_option('mismatch')
        assert page.locator('.quick-copy').count()==1
        widths('.history-advanced')
        page.screenshot(path=out/'advanced.png')
        btn('全解除').click()
        btn('詳細条件').click()
        btn('DOC-0 から新規作成').click()
        assert page.locator('.document-form-grid input[type=date]').first.input_value()=='2026-12-25'
        assert page.get_by_label('明細 1 の単価').input_value()=='100'
        btn('キャンセル').click()
        nav('販売')
        btn('直接作成').click()
        page.locator('.document-form-grid select').nth(1).select_option('甲商店')
        btn('明細 1 の品名を検索').click()
        search=page.locator('[cmdk-input]')
        search.press('ArrowDown')
        assert page.locator('[cmdk-item][aria-selected=true]').count()==1
        search.fill('存在しない商品')
        search.press('Enter')
        assert search.is_visible()
        search.fill('白子')
        search.fill('ﾄﾗふぐ Ｐ-０１')
        assert '前回 ¥100 / kg' in page.locator('[cmdk-item]').inner_text()
        widths('.sales-pick')
        search.dispatch_event('keydown',{'key':'Enter','isComposing':True})
        assert search.is_visible()
        search.press('Enter')
        page.wait_for_selector('[aria-label="明細 1 の数量"]:focus')
        assert page.get_by_label('明細 1 の単価').input_value()=='150'
        page.get_by_label('明細 1 の数量').fill('4')
        page.get_by_text('在庫不足の可能性',exact=False).wait_for()
        btn('キャンセル').click()
        assert actions()==[]
        nav('在庫・商品')
        page.get_by_label('商品を検索').fill('ﾄﾗふぐ Ｐ-０１')
        assert page.locator('.product-table tbody tr').count()==1
        page.get_by_label('商品を検索').fill('')
        btn('ふぐ類').first.click()
        btn('長崎').click()
        assert page.locator('.product-table tbody tr').count()==1
        widths('.master-toolbar')
        btn('履歴・入庫').click()
        page.evaluate('window.__fixtures.failLogs=true')
        page.get_by_placeholder('例: 50').fill('3')
        btn('✅ 入庫確定').click()
        page.get_by_text('再登録せず',exact=False).wait_for()
        assert btn('✅ 入庫確定').is_disabled()
        page.evaluate('window.__fixtures.failLogs=false')
        btn('再読込').click()
        assert actions()==['adjust']
        page.get_by_label('調整理由').fill('テスト')
        page.locator('#adj-qty').fill('-1')
        page.evaluate('window.__fixtures.failLogs=true')
        btn('調整').click()
        assert btn('調整').is_disabled()
        page.evaluate('window.__fixtures.failLogs=false')
        btn('再読込').click()
        assert actions()==['adjust','adjust']
        assert page.evaluate('window.__fixtures.products[0].stock')==5
        btn('×').click()
        nav('マスター・設定')
        page.get_by_label('顧客を検索').fill('０７８１２３')
        assert page.locator('.customer-table tbody tr').count()==1
        page.get_by_label('顧客を検索').fill('')
        page.get_by_label('PCAコード未設定のみ').check()
        assert page.locator('.customer-table tbody tr').count()==1
        widths('.master-toolbar')
        nav('請求・発行履歴')
        page.get_by_label('取引先で絞り込み').select_option('甲商店')
        btn('出力').click()
        page.get_by_label('PCA売上出力の開始月').fill('2026-12')
        page.get_by_label('PCA売上出力の終了月').fill('2026-12')
        assert '2件 ／ 2行' in page.locator('.pca-preview').inner_text()
        assert '未出力 1件' in page.locator('.pca-preview').inner_text()
        assert '請求書・領収書（1件）' in page.locator('#history-export').inner_text()
        widths('#history-export')
        with page.expect_download() as download:
            btn('請求書PCA（45列）').click()
        data=download.value.path()
        assert data.read_bytes().startswith(bytes.fromhex('efbbbf'))
        with data.open(encoding='utf-8-sig', newline='') as f:
            rows=list(csv.reader(f))
        assert len(rows)==2 and all(len(row)==45 for row in rows)
        assert [r[26] for r in rows]==['甲商店','乙商店']
        page.get_by_label('PCA売上出力の開始月').fill('2027-01')
        assert page.locator('.pca-preview').count()==0
        btn('出力').click()
        btn('複数選択').click()
        page.get_by_label('DOC-0 を選択').check()
        page.get_by_label('DOC-1 を選択').check()
        btn('請求書まとめ発行').click()
        page.evaluate('Object.assign(window.__fixtures,{failHistory:true,failPdf:true})')
        page.locator('.app-modal button').filter(has_text='請求書発行＋PDF生成').click()
        btn('履歴を再読込').wait_for()
        assert btn('PDFのみ再生成').is_visible()
        assert btn('複数選択').is_disabled()
        page.evaluate('Object.assign(window.__fixtures,{failHistory:false,failPdf:false})')
        btn('履歴を再読込').click()
        btn('PDFのみ再生成').click()
        assert actions()==['adjust','adjust','invoice','pdf','pdf']
        assert btn('PDFのみ再生成').count()==0
        assert page.evaluate('window.__fixtures.audit.map(e=>e.eventType)')==['saved']
        btn('DOC-2 から新規作成').click()
        btn('保存').click()
        page.get_by_text('DEL-NEW',exact=True).first.wait_for()
        assert actions()[-1]=='create' and actions().count('create')==1
        saved=page.evaluate('window.__requests.at(-1).p_payload.doc')
        assert 'repeatFrom' not in saved and not saved.get('id') and not saved.get('sourceIds') and saved['items'][0]['price']==100
        assert not errors, errors
        print('PASS',actions())
    except Exception:
        print(errors,page.locator('body').inner_text()[-850:])
        raise
    finally:
        browser.close()
