#!/usr/bin/env python3
import json
import os
import sys
import time
from pathlib import Path

home = Path(os.environ['HOME'])
if 'KAVO_LAUNCH_LOG' in os.environ:
    with open(os.environ['KAVO_LAUNCH_LOG'], 'a') as f:
        print('opencode' if sys.argv[1] != 'acp' else 'agent', file=f)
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

if sys.argv[1] == 'serve':
    sys.dont_write_bytecode = True
    from opencode_server import serve
    serve()
    sys.exit()

assert sys.argv[1] == 'acp'


def send(**data):
    print(json.dumps(dict(jsonrpc='2.0', **data)), flush=True)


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
        result = dict(protocolVersion=1, agentInfo=dict(name='Kimi Code CLI'),
                      agentCapabilities=dict(sessionCapabilities=dict(resume={})))
    elif method in ('session/new', 'session/resume'):
        result = dict(sessionId=None if p.get('sessionId') == 'invalid-id' else 'a')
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
