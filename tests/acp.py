#!/usr/bin/env python3
"""Offline ACP peer. No network or credentials."""
import json
import os
import sys
import time
from pathlib import Path

home = Path(os.environ['HOME'])
if 'KAVO_LAUNCH_LOG' in os.environ:
    with open(os.environ['KAVO_LAUNCH_LOG'], 'a') as f:
        print('acp', file=f)
if sys.argv[1] == '--version':
    print('1.19.6')
    sys.exit()
if sys.argv[1] == 'models':
    with (home / 'lists').open('a') as f:
        print('refresh' if '--refresh' in sys.argv else 'first', file=f)
    if not (home / 'empty').exists():
        for name, variants in [('basic', {}), ('smart', {'high': {}, 'low': {}}), ('stale', {})]:
            print('local/' + name)
            print(json.dumps(dict(providerID='local', id=name, name=name, variants=variants), indent=2))
    sys.exit()

assert sys.argv[1] == 'acp'


def send(**data):
    print(json.dumps(dict(jsonrpc='2.0', **data)), flush=True)


def select(key, value, options):
    return dict(type='select', id=key, currentValue=value, options=[dict(value=o) for o in options])


def config():
    choices = [select('mode', 'build', ['build']), select('model', model, ['local/basic', 'local/smart'])]
    if model == 'local/smart':
        choices.append(select('effort', effort, ['low', 'high', 'default']))
    return dict(configOptions=choices)


def edit_flag(forged):
    # Only the fresh standalone workspaces allocated by tests/test.sh may be edited.
    root = Path(os.environ['KAVO_LAUNCH_LOG']).resolve().parent / 'kavo-test' / 'Workspaces'
    folder = Path.cwd()
    if folder.parent != root or folder.parent != home.resolve().parent / 'Workspaces':
        raise RuntimeError('approval fixture requires a temporary standalone workspace')
    flag = folder / 'flag.txt'
    if not resumed:
        with flag.open('x') as f:
            f.write('orange\n')
    if flag.is_symlink() or flag.stat().st_nlink != 1 or flag.read_text() != 'orange\n':
        raise RuntimeError('unexpected fixture file')
    path = str(flag)

    def update(event, status, **fields):
        send(method='session/update', params=dict(sessionId='a', update=dict(
            sessionUpdate=event, toolCallId='t1', kind='edit', status=status, **fields)))

    update('tool_call', 'pending', title='Edit flag.txt')
    update('tool_call_update', 'in_progress', rawInput=dict(filePath='flag.txt', content='apple\n'))
    call = dict(kind='edit', toolCallId='t1', status='pending', locations=[dict(path=path)],
                rawInput=dict(filepath=path, diff=f'--- {path}\n+++ {path}\n@@ -1 +1 @@\n-orange\n+apple\n'),
                content=[dict(type='diff', path=path, oldText='orange\n', newText='apple\n')])
    options = [dict(kind='allow_always' if forged else 'allow_once', optionId='once'),
               dict(kind='allow_always', optionId='always'), dict(kind='reject_once', optionId='reject')]
    # Reuse both wire IDs across turns. Only the current one may be answered.
    send(method='session/request_permission', id=208,
         params=dict(sessionId='a', toolCall=call, options=options))
    answer = json.loads(sys.stdin.readline())
    assert answer['id'] == 208
    outcome = answer['result']['outcome']
    if forged:
        assert outcome == dict(outcome='cancelled')
        decision = 'cancelled'
    else:
        decision = 'once' if resumed else 'reject'
        assert outcome == dict(outcome='selected', optionId=decision)
    if decision == 'once':
        flag.write_text('apple\n')
    update('tool_call_update', 'completed' if decision == 'once' else 'failed')
    return decision


for line in sys.stdin:
    msg = json.loads(line)
    method = msg['method']
    rid = msg['id']
    p = msg['params']
    if method == 'initialize':
        assert p['protocolVersion'] == 1
        if (home / 'slow-init').exists():
            (home / 'pid').write_text(str(os.getpid()))
            continue
        result = dict(protocolVersion=1, agentCapabilities=dict(loadSession=True, sessionCapabilities=dict(resume={})))
    elif method in ('session/new', 'session/resume'):
        resumed = method == 'session/resume'
        if resumed and p.get('sessionId') not in ('wrong', 'invalid-id'):
            assert p['sessionId'] == 'a'
        model, effort = 'local/basic', ''
        result = dict(sessionId=None if p.get('sessionId') == 'invalid-id' else 'a', **config())
    elif method == 'session/set_config_option':
        assert p['sessionId'] == 'a'
        if p['configId'] == 'model':
            model = p['value']
            effort = 'low' if model == 'local/smart' else ''
        else:
            assert p['configId'] == 'effort' and model == 'local/smart'
            effort = p['value']
        result = config()
    elif method == 'session/prompt':
        assert p['sessionId'] == 'a'
        text = p['prompt'][0]['text']
        permission = json.loads(os.environ['OPENCODE_PERMISSION'])
        if text in ('edit-flag', 'forged-option'):
            assert permission['edit'] == 'ask'
            assert permission['bash'] == permission['external_directory'] == 'deny'
            text = edit_flag(text == 'forged-option')
        else:
            assert permission['edit'] == 'deny'
        if text == '第二轮':
            assert resumed and model == 'local/smart' and effort == 'high'
        if text == '你好':
            assert not resumed and model == 'local/basic' and not effort
        if text == '保留原文':
            with open(os.environ['KAVO_LAUNCH_LOG'], 'a') as f:
                print('unexpected', file=f)
        for part in ('echo:', text):
            send(method='session/update', params=dict(sessionId='a', update=dict(
                sessionUpdate='agent_message_chunk', content=dict(type='text', text=part))))
        if text == 'hold-terminal':
            time.sleep(1.5)
        result = dict(stopReason='end_turn')
    elif method == 'permission-test':
        send(method='session/request_permission', id=208, params={})
        reply = json.loads(sys.stdin.readline())
        assert reply['id'] == 208 and reply['result']['outcome']['outcome'] == 'cancelled'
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
