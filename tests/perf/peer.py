import json
import os
import sys
import time


def reply(start, text, emit):
    stage = text.removeprefix('kavo-perf-')
    assert stage in ('new', 'next', 'first', 'end')
    if stage == 'first':
        time.sleep(1.5)
    first = time.monotonic_ns()
    emit()
    if stage == 'end':
        time.sleep(1.5)
    end = time.monotonic_ns()
    with open(os.environ['KAVO_LAUNCH_LOG'], 'a') as log:
        print('KAVO_PEER', stage, first - start, end - start, file=log)


def codex():
    for line in sys.stdin:
        start = time.monotonic_ns()
        msg = json.loads(line)
        if msg['method'] == 'thread/goal/get':
            assert msg['params']['threadId'] == 'a'
            print(json.dumps(dict(id=msg['id'], result=dict(goal=None))), flush=True)
            continue
        assert msg['method'] == 'turn/start' and msg['params']['threadId'] == 'a'
        text = msg['params']['input'][0]['text']
        turn = 't' + str(msg['id'])
        print(json.dumps(dict(id=msg['id'], result=dict(turn=dict(id=turn)))), flush=True)
        params = dict(threadId='a', turnId=turn, itemId='m', delta=text)
        if text == 'kavo-perf-cancel':
            print(json.dumps(dict(method='item/agentMessage/delta', params=params)), flush=True)
            stop = json.loads(next(sys.stdin))
            assert stop['method'] == 'turn/interrupt' and stop['params']['turnId'] == turn
            print(json.dumps(dict(id=stop['id'], result={})), flush=True)
            print(json.dumps(dict(method='turn/completed', params=dict(
                threadId='a', turn=dict(id=turn, status='interrupted')))), flush=True)
            continue
        reply(start, text, lambda: print(json.dumps(dict(method='item/agentMessage/delta', params=params)), flush=True))
        print(json.dumps(dict(method='turn/completed', params=dict(
            threadId='a', turn=dict(id=turn, status='completed')))), flush=True)


if __name__ == '__main__':
    codex()
