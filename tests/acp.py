#!/usr/bin/env python3
import json
import os
import sys
import time
from pathlib import Path
from threading import Thread

home = Path(os.environ['HOME'])
if 'KAVO_LAUNCH_LOG' in os.environ:
    with open(os.environ['KAVO_LAUNCH_LOG'], 'a') as f:
        print('acp', file=f)
version_barrier = (home / 'version-barrier').exists()
if sys.argv[1] == '--version':
    if version_barrier:
        until = time.monotonic() + 5
        while not (home / 'peer-started').exists():
            assert time.monotonic() < until
            time.sleep(0.01)
        time.sleep(0.1)
    print('1.19.7' if (home / 'bad-version').exists() else '1.19.6')
    sys.exit()
if sys.argv[1] == 'models':
    with (home / 'lists').open('a') as f:
        print('refresh' if '--refresh' in sys.argv else 'first', file=f)
    if not (home / 'empty').exists():
        for name, variants in [('basic', {}), ('smart', {'high': {}, 'low': {}}), ('stale', {}), ('conflict', {})]:
            print('local/' + name)
            print(json.dumps(dict(providerID='local', id=name, name=name, variants=variants, capabilities=dict(input=dict(image=name == "basic"))), indent=2))
    sys.exit()

assert sys.argv[1] == 'acp'
if version_barrier:
    (home / 'peer-started').write_text(str(os.getpid()))


def send(**data):
    print(json.dumps(dict(jsonrpc='2.0', **data)), flush=True)


def chunk(mid, text):
    send(method='session/update', params=dict(sessionId=sid, update=dict(
        sessionUpdate='agent_message_chunk', messageId=mid, content=dict(type='text', text=text))))


def auto_compact():
    import sqlite3
    db = sqlite3.connect(os.environ['OPENCODE_DB'])
    db.execute('CREATE TABLE IF NOT EXISTS message (id TEXT PRIMARY KEY, session_id TEXT, data TEXT)')
    meta = dict(role='assistant', summary=True)
    for mid, session, data in [('summary', sid, meta), ('other-summary', 'other', meta),
                               ('answer', sid, dict(role='assistant'))]:
        db.execute('INSERT OR REPLACE INTO message VALUES (?, ?, ?)', (mid, session, json.dumps(data)))
    db.commit()
    chunk('summary', 'internal ')
    chunk('summary', 'notes')
    db.execute('UPDATE message SET data=? WHERE id=?', (json.dumps(dict(meta, finish='stop')), 'summary'))
    db.commit()
    db.close()
    chunk('other-summary', 'visible')
    chunk('answer', '## Objective')
    chunk('answer', ' and summary')


def select(key, value, options):
    return dict(type='select', id=key, currentValue=value, options=[dict(value=o) for o in options])


def config():
    choices = [select('mode', 'build', ['build']), select('model', model, ['local/basic', 'local/smart', 'local/conflict'])]
    if model == 'local/smart':
        choices.append(select('effort', effort, ['low', 'high', 'default']))
    return dict(configOptions=choices)


def cancel_turn(tail):
    cancel = json.loads(sys.stdin.readline())
    assert cancel == dict(jsonrpc='2.0', method='session/cancel', params=dict(sessionId=sid))
    pending = home / 'cancel-pending'
    pending.touch(exist_ok=False)
    send(method='session/update', params=dict(sessionId=sid, update=dict(
        sessionUpdate='agent_message_chunk', content=dict(type='text', text=tail))))

    def finish():
        while pending.exists():
            time.sleep(0.01)
        send(id=rid, result=dict(stopReason='cancelled'))

    Thread(target=finish, daemon=True).start()
    for _ in sys.stdin:
        with open(os.environ['KAVO_LAUNCH_LOG'], 'a') as f:
            print('unexpected', file=f)
        raise AssertionError('additional request after cancel')
    sys.exit()


def command_request():
    assert permission['edit'] == 'allow' and permission['bash'] == 'ask'
    assert permission['external_directory'] == 'deny'
    flag = fixture_flag()
    if flag.is_symlink() or flag.stat().st_nlink != 1 or flag.read_text() != 'apple\n':
        raise RuntimeError('unexpected auto-edit file')
    send(method='session/update', params=dict(sessionId=sid, update=dict(
        sessionUpdate='tool_call', toolCallId='edit', kind='edit', status='in_progress',
        rawInput=dict(filePath='flag.txt', content='pear\n'))))
    flag.write_text('pear\n')
    send(method='session/update', params=dict(sessionId=sid, update=dict(
        sessionUpdate='tool_call_update', toolCallId='edit', status='completed')))
    command = 'bun test'
    send(method='session/update', params=dict(sessionId=sid, update=dict(
        sessionUpdate='tool_call', toolCallId='cmd', kind='execute', status='in_progress',
        title='Run tests', rawInput=dict(command=command, cwd=str(Path.cwd())))))
    call = dict(kind='execute', toolCallId='cmd', status='pending', locations=[],
                rawInput=dict(command=command))
    options = [dict(kind='allow_once', optionId='once'), dict(kind='reject_once', optionId='reject')]
    send(method='session/request_permission', id=42,
         params=dict(sessionId=sid, toolCall=call, options=options))
    answer = json.loads(sys.stdin.readline())
    assert answer['id'] == 42
    assert answer['result']['outcome'] == dict(outcome='selected', optionId='once')
    send(method='session/update', params=dict(sessionId=sid, update=dict(
        sessionUpdate='tool_call_update', toolCallId='cmd', status='completed')))


def fixture_flag():
    root = Path(os.environ['KAVO_LAUNCH_LOG']).resolve().parent / 'kavo-test' / str(os.getppid()) / 'Workspaces'
    folder = Path.cwd()
    if folder.parent != root or folder.parent != home.resolve().parent / 'Workspaces':
        raise RuntimeError('approval fixture requires a temporary standalone workspace')
    return folder / 'flag.txt'


def edit_flag(forged, stopping):
    flag = fixture_flag()
    create = text == 'create-flag'
    if not resumed and not create:
        with flag.open('x') as f:
            f.write('orange\n')
    if flag.is_symlink() or (not create and (flag.stat().st_nlink != 1 or flag.read_text() != 'orange\n')):
        raise RuntimeError('unexpected fixture file')
    path = str(flag)

    def update(event, status, **fields):
        send(method='session/update', params=dict(sessionId=sid, update=dict(
            sessionUpdate=event, toolCallId='c', kind='edit', status=status, **fields)))

    update('tool_call', 'pending', title='Edit flag.txt')
    update('tool_call_update', 'in_progress', rawInput=dict(filePath='flag.txt', content='apple\n'))
    call = dict(kind='edit', toolCallId='c', status='pending', locations=[dict(path=path)],
                rawInput=dict(filepath=path, diff=f'--- {path}\n+++ {path}\n@@ -1 +1 @@\n-orange\n+apple\n'),
                content=[dict(type='diff', path=path, oldText='orange\n', newText='apple\n')])
    if create:
        call['content'][0]['oldText'] = ''
        call['rawInput']['diff'] = f'--- {path}\n+++ {path}\n@@ -0,0 +1 @@\n+apple\n'
    options = [dict(kind='allow_always' if forged else 'allow_once', optionId='once'),
               dict(kind='allow_always', optionId='always'), dict(kind='reject_once', optionId='reject')]
    send(method='session/request_permission', id=42,
         params=dict(sessionId=sid, toolCall=call, options=options))
    if text == 'cut-edit':
        time.sleep(1)
        sys.exit()
    answer = json.loads(sys.stdin.readline())
    assert answer['id'] == 42
    outcome = answer['result']['outcome']
    if forged or stopping:
        assert outcome == dict(outcome='cancelled')
        if stopping:
            cancel_turn('approval-tail')
        decision = 'cancelled'
    else:
        decision = 'once' if resumed or create else 'reject'
        assert outcome == dict(outcome='selected', optionId=decision)
    if decision == 'once':
        with flag.open('x' if create else 'w') as f:
            f.write('apple\n')
    update('tool_call_update', 'completed' if decision == 'once' else 'failed')
    return decision


prompts = 0
closed_session = None
refuse_close = False
for line in sys.stdin:
    if version_barrier:
        (home / 'received').touch()
    received = time.monotonic_ns()
    msg = json.loads(line)
    method = msg['method']
    rid = msg['id']
    p = msg['params']
    if method == 'initialize':
        assert p['protocolVersion'] == 1
        if (home / 'slow-init').exists():
            (home / 'pid').write_text(str(os.getpid()))
            continue
        result = dict(protocolVersion=1, agentCapabilities=dict(loadSession=True, sessionCapabilities=dict(resume={}, close={}), promptCapabilities=dict(image=True)))
        if (home / 'load-only').exists():
            result['agentCapabilities'].pop('sessionCapabilities')
    elif method == 'session/load':
        sid = p['sessionId']
        if sid == 'missing':
            send(id=rid, error=dict(code=-32603, message='missing thread'))
            continue
        send(method='session/request_permission', id=42, params=dict(sessionId=sid))
        answer = json.loads(sys.stdin.readline())
        assert answer['result']['outcome'] == dict(outcome='cancelled')

        def replay(kind, text):
            send(method='session/update', params=dict(sessionId=sid, update=dict(
                sessionUpdate=kind + '_message_chunk', messageId='wrong' if sid == 'wrong-id' else 'native',
                content=dict(type='text', text=text))))

        replay('user', '问题')
        replay('agent', '错' if sid == 'wrong-text' else '答')
        if sid != 'partial':
            replay('agent', '复')
        if sid == 'extra':
            replay('user', 'extra')
        result = {}
    elif method == 'session/close':
        assert p['sessionId'] == sid
        if refuse_close:
            send(id=rid, error=dict(code=-32603, message='session still busy'))
            continue
        closed_session = sid
        result = {}
    elif method in ('session/new', 'session/resume'):
        resumed = method == 'session/resume'
        session_cwd = p['cwd']
        permission = json.loads(os.environ['OPENCODE_PERMISSION'])
        sid = 'a'
        if not resumed and (home / 'alternate-session').exists():
            (home / 'alternate-session').unlink()
            sid = 'w'
        if resumed and p.get('sessionId') not in ('wrong', 'invalid-id'):
            assert p['sessionId'] in ('w', 'a')
            sid = p['sessionId']
        model, effort = 'local/basic', ''
        result = dict(sessionId=None if p.get('sessionId') == 'invalid-id' else sid, **config())
    elif method == 'session/set_config_option':
        assert p['sessionId'] == sid
        if p['configId'] == 'model':
            model = p['value']
            effort = 'low' if model == 'local/smart' else ''
        else:
            assert p['configId'] == 'effort' and model == 'local/smart'
            effort = p['value']
        result = config()
        options = config()['configOptions']
        if model == 'local/conflict':
            options[1]['currentValue'] = 'local/basic'
        send(method='session/update', params=dict(sessionId=sid, update=dict(
            sessionUpdate='config_option_update', configOptions=options)))
    elif method == 'session/prompt':
        assert p['sessionId'] == sid
        text = p['prompt'][0]['text']
        if text.startswith('$inline-check verify'):
            assert text.count('fixture-body-only') == 1 and 'description:' not in text
            text = 'skill-loaded'
        if text in ('attachment-image', '请查看附件。'):
            image = p['prompt'][1]
            assert len(p['prompt']) == 2 and image['type'] == 'image'
            assert image['mimeType'] == 'image/png' and image['data'].startswith('iVBOR')
            if text == '请查看附件。':
                assert model == 'local/smart'
                text = '当前模型无法识别这张图片'
            else:
                text = 'image-received'
        if text == 'attachment-followup':
            assert len(p['prompt']) == 1 and resumed
        if text.endswith('side-opencode'):
            assert not resumed and 'echo:fresh-opencode' in text and 'empty-acp' not in text
            assert text.endswith('Current user request:\nside-opencode')
            text = 'side-quoted-ok'
        if text.endswith('fresh-opencode'):
            assert not resumed and text == 'fresh-opencode'
        if text.endswith('continue-moved-opencode'):
            assert not resumed and 'echo:你好' in text
            assert text.endswith('Current user request:\ncontinue-moved-opencode')
            assert Path(session_cwd) == Path.cwd() and Path.cwd().name == 'docs'
            text = 'continued-in-docs'
        if text.endswith('after-move'):
            assert resumed and text == 'after-move'
        if text.endswith('branch-opencode'):
            assert not resumed and 'echo:你好' in text and text.count('你好') == 2
            assert text.endswith('Current user request:\nbranch-opencode')
            text = 'branch-ok'
        if text.endswith('queue-opencode'):
            assert not resumed and 'final3' in text and 'independent' not in text
            assert model == 'local/smart' and effort == 'high'
            text = 'queued-acp'
        if text.endswith('new-opencode'):
            assert not resumed and 'edited excerpt' in text and 'final3' not in text
            assert 'expect-high' not in text and text.endswith('Current user request:\nnew-opencode')
            text = 'new-acp'
        if text.endswith('handoff-after-failure'):
            assert not resumed and 'handoff-source-task' in text and 'wait-for-stop' in text
            assert 'cargo test' in text and '101' in text and '已中断' in text and '已失败' in text
            assert all(value not in text for value in ['waiting-for-stop', 'private-', 'failed normally'])
            assert text.endswith('Current user request:\nhandoff-after-failure')
            text = 'handoff-verified'
        if text.endswith('handoff-opencode'):
            assert resumed and 'handoff-codex' in text and 'final3' in text
            assert '你好' not in text and text.endswith('Current user request:\nhandoff-opencode')
            text = 'received'
        if text in ("ask-colors", "skip-colors"):
            form = dict(type="object", required=["colors"], properties=dict(colors=dict(
                title="Colors", type="array", items=dict(type="string", enum=["Red", "Blue"]))))
            send(id="colors", method="elicitation/create", params=dict(sessionId=sid, mode="form",
                 message="Which colors?", requestedSchema=form))
            response = json.loads(sys.stdin.readline())
            assert response["id"] == "colors"
            if text == "ask-colors":
                assert response["result"] == dict(action="accept", content=dict(colors=["Red", "Blue"]))
                text = "answered"
            else:
                assert response["result"] == dict(action="cancel")
                text = "skipped"
        if text == 'empty-acp':
            send(id=rid, result=dict(stopReason='end_turn'))
            continue
        if text == '/compact':
            assert resumed and p['prompt'] == [dict(type='text', text='/compact')]
            chunk('manual', 'internal notes')
            for session, used in [(sid, 15000), ('other', 99000)]:
                send(method='session/update', params=dict(sessionId=session, update=dict(
                    sessionUpdate='usage_update', used=used, size=100000)))
            send(id=rid, result=dict(stopReason='end_turn'))
            continue
        if text == 'auto-compact':
            auto_compact()
            send(id=rid, result=dict(stopReason='end_turn'))
            continue
        if text.endswith('login-expired'):
            send(id=rid, error=dict(code=-32603, message='API key expired'))
            continue
        if text in ('null-error', 'both-results'):
            if text == 'null-error':
                send(id=rid, error=None)
            else:
                send(id=rid, error=dict(code=-32000, message='login'), result=dict(stopReason='end_turn'))
            continue
        if text == 'auto-command':
            command_request()
        elif text == 'full-access':
            assert permission['edit'] == permission['bash'] == permission['external_directory'] == 'allow'
        elif text in ('edit-flag', 'forged-option', 'quit-edit', 'cut-edit', 'create-flag'):
            assert permission['edit'] == 'ask'
            assert permission['bash'] == 'ask' and permission['external_directory'] == 'deny'
            text = edit_flag(text == 'forged-option', text == 'quit-edit')
        else:
            assert permission['edit'] == 'ask'
            assert permission['bash'] == 'ask' and permission['external_directory'] == 'deny'
        prompts += 1
        if text == 'refuse-close':
            refuse_close = True
        if text == 'process-probe':
            if closed_session:
                assert resumed and closed_session != sid
                send(method='session/update', params=dict(sessionId=closed_session, update=dict(
                    sessionUpdate='agent_message_chunk', content=dict(type='text', text='late'))))
                send(method='session/request_permission', id=57, params=dict(sessionId=closed_session))
                assert json.loads(sys.stdin.readline())['result']['outcome']['outcome'] == 'cancelled'
            text = f'process-{prompts}-{"resume" if resumed else "new"}'
        if text == 'alternate-session':
            (home / 'alternate-session').touch()
        if text == '第二轮':
            assert resumed and model == 'local/smart' and effort == 'high'
        if text == '你好':
            assert not resumed and model == 'local/basic' and not effort
        if text == '保留原文':
            with open(os.environ['KAVO_LAUNCH_LOG'], 'a') as f:
                print('unexpected', file=f)
        if text.startswith("kavo-perf-"):
            sys.dont_write_bytecode = True
            from perf.peer import reply
            update = dict(sessionUpdate="agent_message_chunk", content=dict(type="text", text=text))
            if text == "kavo-perf-cancel":
                send(method="session/update", params=dict(sessionId=sid, update=update))
                stop = json.loads(next(sys.stdin))
                assert stop['method'] == 'session/cancel' and stop['params']['sessionId'] == sid
                send(id=rid, result=dict(stopReason="cancelled"))
                continue
            reply(received, text, lambda: send(method="session/update", params=dict(sessionId=sid, update=update)))
            send(id=rid, result=dict(stopReason="end_turn"))
            continue
        for part in ('echo:', text):
            if text == 'quit-stream' and part == text:
                time.sleep(0.1)
            send(method='session/update', params=dict(sessionId=sid, update=dict(
                sessionUpdate='agent_message_chunk', content=dict(type='text', text=part))))
        if text == 'quit-stream':
            assert not resumed
            cancel_turn('-tail')
        if text == 'hold-terminal':
            time.sleep(1.5)
        result = dict(stopReason='end_turn')
    elif method == 'fixture/flood':
        for _ in range(400):
            send(method='session/update', params=dict(sessionId='a', update=dict(
                sessionUpdate='agent_message_chunk', content=dict(type='text', text='字' * 256))))
        send(method='session/update', params=dict(sessionId='a', update=dict(
            sessionUpdate='tool_call', toolCallId='end', kind='read', status='completed',
            content=[dict(type='content', content=dict(type='text', text='z' * 100000))])))
        result = dict(stopReason='end_turn')
    elif method == 'fixture/hang':
        cancel = json.loads(sys.stdin.readline())
        assert cancel.get('method') == 'session/cancel' and cancel['params']['sessionId'] == 'a'
        for line in sys.stdin:
            raise AssertionError('more than one cancel')
        sys.exit()
    elif method == 'permission-test':
        send(method='session/request_permission', id=42, params={})
        reply = json.loads(sys.stdin.readline())
        assert reply['id'] == 42 and reply['result']['outcome']['outcome'] == 'cancelled'
        result = {}
    elif method == 'timeout':
        continue
    elif method == 'invalid':
        print('{', flush=True)
        continue
    elif method == 'mismatch':
        rid, result = 99, {}
    else:
        sys.exit(1)
    send(id=rid, result=result)
