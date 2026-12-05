"""End-to-end check of the local DEMO. Requires Python Playwright + Chromium."""
import json
import os
import sys
from playwright.sync_api import sync_playwright, expect

url = sys.argv[1] if len(sys.argv) > 1 else 'http://localhost:8080'
with sync_playwright() as p:
    kwargs = {'headless': True, 'args': ['--no-sandbox']}
    if os.environ.get('BROWSER_CONFIG'):
        with open(os.environ['BROWSER_CONFIG']) as source:
            cfg = json.load(source)
        kwargs.update(executable_path=cfg['path'], args=cfg['args'])
    elif os.environ.get('CHROMIUM_EXECUTABLE_PATH'):
        kwargs['executable_path'] = os.environ['CHROMIUM_EXECUTABLE_PATH']
    browser = p.chromium.launch(**kwargs)
    page = browser.new_page(viewport={'width': 1440, 'height': 1050})
    errors = []
    page.on('pageerror', lambda e: errors.append(str(e)))
    page.goto(url, wait_until='domcontentloaded')
    page.get_by_role('button', name='Кабинет преподавателя').click()
    expect(page.get_by_role('heading', name='Практические работы', exact=True)).to_be_visible()
    assert page.locator('.task-card').count() == 4
    if os.environ.get('SCREENSHOT_DIR'):
        page.screenshot(path=os.path.join(os.environ['SCREENSHOT_DIR'], 'admin-preview.png'), full_page=True)

    page.get_by_role('button', name='Учебные группы', exact=True).click()
    page.get_by_role('button', name='Создать группу', exact=True).click()
    page.get_by_label('Название группы', exact=True).fill('ТЕСТ-26')
    page.locator('dialog').get_by_role('button', name='Создать группу', exact=True).click()
    expect(page.get_by_role('heading', name='ТЕСТ-26', exact=True)).to_be_visible()

    page.get_by_role('button', name='Пользователи', exact=True).click()
    page.get_by_role('button', name='Добавить пользователя', exact=True).click()
    page.get_by_label('Фамилия, имя, отчество').fill('Тестовый Студент')
    page.get_by_label('Электронная почта', exact=True).fill('test@example.test')
    page.get_by_label('Группа', exact=True).select_option(label='ТЕСТ-26')
    page.get_by_label('Начальный пароль').fill('OnlyDemo12345')
    page.get_by_role('button', name='Создать аккаунт', exact=True).click()
    expect(page.get_by_text('test@example.test', exact=True)).to_be_visible()

    page.get_by_role('button', name='Практические работы', exact=True).click()
    page.get_by_role('button', name='Создать практику', exact=True).click()
    page.get_by_label('Название', exact=True).fill('Контрольный прототип')
    page.get_by_label('Описание и требования').fill('Тест полного сценария сдачи.')
    page.get_by_label('Учебная группа', exact=True).select_option(label='2ТиТО-25')
    page.get_by_role('button', name='Создать черновик').click()
    expect(page.locator('dialog h2')).to_have_text('Контрольный прототип')
    assert page.get_by_role('button', name='Опубликовать', exact=True).count() == 0
    page.get_by_label('Файл задания', exact=True).set_input_files({'name': 'test.html', 'mimeType': 'text/html', 'buffer': b'<h1>Sandbox check</h1><script>parent.window.injectionSucceeded=true</script>'})
    page.get_by_role('button', name='Загрузить задание', exact=True).click()
    page.get_by_role('button', name='Опубликовать', exact=True).click()
    expect(page.get_by_text('Опубликовано', exact=True).last).to_be_visible()
    page.get_by_role('button', name='Закрыть', exact=True).click()

    page.locator('[data-switch]').click()
    expect(page.get_by_role('heading', name='Мои практические работы', exact=True)).to_be_visible()
    page.get_by_role('button', name='Контрольный прототип', exact=True).click()
    page.get_by_role('button', name='Открыть', exact=True).click()
    expect(page.frame_locator('#html-preview').get_by_role('heading', name='Sandbox check')).to_be_visible()
    assert page.evaluate('window.injectionSucceeded') is None
    assert page.locator('#html-preview').get_attribute('sandbox') == ''
    page.get_by_role('button', name='Закрыть', exact=True).click()
    page.get_by_role('button', name='Контрольный прототип', exact=True).click()
    page.get_by_label('Файл выполненной работы', exact=True).set_input_files({'name': 'student.docx', 'mimeType': 'application/vnd.openxmlformats-officedocument.wordprocessingml.document', 'buffer': b'PK-demo-result'})
    page.get_by_role('button', name='Отправить работу', exact=True).click()
    expect(page.get_by_text('Работа отправлена на проверку', exact=True)).to_be_visible()
    page.get_by_role('button', name='Закрыть', exact=True).click()
    page.locator('[data-switch]').click()
    page.get_by_role('button', name='Контрольный прототип', exact=True).click()
    row = page.get_by_role('row').filter(has_text='Алексей Смирнов')
    row.get_by_role('button', name='Проверить').click()
    page.get_by_label('Оценка', exact=True).select_option('4')
    page.get_by_label('Комментарий', exact=True).fill('Работа проверена.')
    page.get_by_role('button', name='Сохранить результат', exact=True).click()
    expect(page.locator('dialog').get_by_text('Оценка: 4', exact=True)).to_be_visible()
    page.get_by_role('button', name='Закрыть', exact=True).click()
    page.locator('[data-switch]').click()
    expect(page.locator('#results').get_by_text('Оценка: 4', exact=True)).to_be_visible()
    page.get_by_label('Поиск практических работ').fill('Несуществующее задание')
    expect(page.get_by_role('heading', name='Ничего не найдено')).to_be_visible()
    page.get_by_label('Поиск практических работ').fill('')
    page.reload(wait_until='domcontentloaded')
    expect(page.locator('#results').get_by_text('Оценка: 4', exact=True)).to_be_visible()
    page.set_viewport_size({'width': 390, 'height': 844})
    assert not page.evaluate('document.documentElement.scrollWidth > innerWidth'), 'Mobile page overflow'
    if os.environ.get('SCREENSHOT_DIR'):
        page.screenshot(path=os.path.join(os.environ['SCREENSHOT_DIR'], 'student-mobile.png'), full_page=True)
    page.get_by_role('button', name='Контрольный прототип', exact=True).click()
    expect(page.get_by_text('Работа оценена: 4', exact=True)).to_be_visible()
    assert not page.evaluate('document.documentElement.scrollWidth > innerWidth'), 'Mobile modal overflow'
    assert not errors, errors
    print('Browser checks passed: accounts, groups, draft, material, publication, sandbox, submission, review, reload, search, mobile.')

    # Exercise the production browser adapter with controlled Auth/HTTP responses.
    # No real Firebase account, credentials or cloud data are used here.
    import hashlib
    context = browser.new_context()
    remote = context.new_page()
    origin = url.rstrip('/')
    api_origin = 'https://api.example.test'
    fingerprint = hashlib.sha256(bytes([1, 2, 3, 4])).hexdigest()
    server_state = {'complete': False, 'offset': 0, 'init': 0, 'chunks': 0, 'finalize': 0}
    public = {'id': 'resume', 'name': 'test.docx', 'size': 4, 'fingerprint': fingerprint, 'mime': 'application/octet-stream'}

    def route_remote(route):
        request = route.request
        headers = {'Access-Control-Allow-Origin': origin, 'Access-Control-Allow-Headers': 'Authorization, Content-Type', 'Access-Control-Allow-Methods': 'GET, POST, PUT, OPTIONS'}
        if request.method == 'OPTIONS':
            route.fulfill(status=204, headers=headers)
            return
        path = request.url.split('/practicum-api', 1)[1].split('?')[0]
        if path == '/uploads' and request.method == 'POST':
            server_state['init'] += 1
            body = {**public, 'state': 'pending'}
        elif path == '/uploads/resume':
            body = {**public, 'state': 'complete' if server_state['complete'] else 'pending'}
        elif path.endswith('/status'):
            body = {**public, 'state': 'pending', 'offset': server_state['offset']}
        elif path.endswith('/chunk'):
            server_state['chunks'] += 1
            server_state['offset'] = 4
            route.abort('connectionreset')
            return
        elif path.endswith('/complete'):
            server_state['finalize'] += 1
            server_state['complete'] = True
            route.fulfill(status=503, headers=headers, json={'error': 'Simulated lost acknowledgement'})
            return
        else:
            raise AssertionError(request.url)
        route.fulfill(headers=headers, json=body)

    context.route(f'{api_origin}/**', route_remote)
    context.route('**/config.js', lambda route: route.fulfill(content_type='text/javascript', body='export const config = ' + json.dumps({'mode': 'firebase', 'apiBase': api_origin + '/practicum-api', 'firebase': {'apiKey': 'public-test', 'projectId': 'test'}})))
    context.route('https://www.gstatic.com/firebasejs/*/firebase-app.js', lambda route: route.fulfill(content_type='text/javascript', headers={'Access-Control-Allow-Origin': '*'}, body='export const initializeApp = () => ({});'))
    auth_stub = """export const getAuth=()=>({currentUser:{uid:'remote-student',getIdToken:async()=> 'test-token'}});
    export const setPersistence=async()=>{}; export const browserSessionPersistence={};
    export const onAuthStateChanged=(auth,fn)=>{queueMicrotask(fn);return()=>{}};
    export const signInWithEmailAndPassword=async()=>{}; export const signOut=async()=>{};"""
    context.route('https://www.gstatic.com/firebasejs/*/firebase-auth.js', lambda route: route.fulfill(content_type='text/javascript', headers={'Access-Control-Allow-Origin': '*'}, body=auth_stub))
    context.route('**/adapter-test', lambda route: route.fulfill(content_type='text/html', body='<script type="module">import {createClient} from "./api.js"; window.adapter = await createClient(); window.adapterReady = true;</script>'))
    remote.goto(origin + '/adapter-test')
    remote.wait_for_function('window.adapterReady === true')
    attempt = """async()=>{try {const result=await window.adapter.upload('taskA','submission',new File([new Uint8Array([1,2,3,4])],'test.docx'),()=>{});return {ok:true,id:result.id};}catch(e){return {ok:false,message:e.message};}}"""
    first = remote.evaluate(attempt)
    assert not first['ok'], first
    assert server_state['offset'] == 4
    assert server_state['complete']
    second = remote.evaluate(attempt)
    assert second == {'ok': True, 'id': 'resume'}, second
    assert server_state['init'] == 1 and server_state['chunks'] == 1 and server_state['finalize'] == 1, server_state
    print('Production browser adapter passed: chunk acknowledged after a lost response; repeated submit after lost final acknowledgement creates no duplicate.')
    browser.close()
