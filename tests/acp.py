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
        assert json.loads(os.environ['OPENCODE_PERMISSION'])['edit'] == 'deny'
        text = p['prompt'][0]['text']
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
