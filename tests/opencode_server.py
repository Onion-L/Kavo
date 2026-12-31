import base64
import hashlib
import json
import os
import sys
import time
import uuid
from http.server import BaseHTTPRequestHandler
from pathlib import Path
from queue import Queue
from socketserver import ThreadingTCPServer
from threading import Event
from urllib.parse import parse_qs, urlparse


home = Path(os.environ['HOME'])
permission = json.loads(os.environ['OPENCODE_PERMISSION'])
password = os.environ['OPENCODE_SERVER_PASSWORD']
auth = 'Basic ' + base64.b64encode(('opencode:' + password).encode()).decode()
prompts = 0
refuse_close = False
closed_session = None
events = Queue()
answers = Queue()
abort = Event()


def fixture_flag(folder):
    root = Path(os.environ['KAVO_LAUNCH_LOG']).resolve().parent / 'kavo-test' / str(os.getppid()) / 'Workspaces'
    if folder.parent != root or folder.parent != home.resolve().parent / 'Workspaces':
        raise RuntimeError('approval fixture requires a temporary standalone workspace')
    return folder / 'flag.txt'


def token():
    return 'msg_' + uuid.uuid4().hex


class Handler(BaseHTTPRequestHandler):
    def log_message(self, *args):
        pass

    def send(self, data):
        body = json.dumps(data).encode()
        self.send_response(200)
        self.send_header('Content-Type', 'application/json')
        self.send_header('Content-Length', str(len(body)))
        self.end_headers()
        self.wfile.write(body)

    def setup_request(self):
        assert self.headers['Authorization'] == auth
        url = urlparse(self.path)
        self.cwd = parse_qs(url.query)['directory'][0]
        self.path = url.path
        self.folder = home / hashlib.sha256(self.cwd.encode()).hexdigest()
        self.folder.mkdir(exist_ok=True)
        self.sid = self.path.split('/')[2] if self.path.startswith('/session/') else ''
        if (home / 'version-barrier').exists():
            (home / 'received').touch()

    def session(self):
        return dict(id=self.sid, directory=self.cwd)

    def history(self):
        return json.loads((self.folder / self.sid).read_text())

    def save(self, data):
        temp = self.folder / token()
        temp.write_text(json.dumps(data))
        temp.replace(self.folder / self.sid)

    def event(self, kind, **fields):
        events.put(dict(type=kind, properties=dict(sessionID=self.sid, **fields)))

    def do_GET(self):
        global events
        self.setup_request()
        if self.path == '/global/health':
            return self.send(dict(healthy=True, version='1.19.6'))
        if self.path == '/path':
            return self.send(dict(directory=self.cwd))
        if self.path == '/config':
            assert os.environ['OPENCODE_DISABLE_PROJECT_CONFIG'] == 'true'
            assert os.environ['OPENCODE_DISABLE_DEFAULT_PLUGINS'] == 'true'
            assert permission['*'] == 'deny'
            return self.send(json.loads(os.environ['OPENCODE_CONFIG_CONTENT']))
        if self.path == '/config/providers':
            models = {key: dict(id=key if key != 'conflict' else 'wrong', providerID='local',
                                variants={'high': {}, 'low': {}} if key == 'smart' else {},
                                limit=dict(context=100000)) for key in ['basic', 'smart', 'conflict']}
            return self.send(dict(providers=[dict(id='local', models=models)]))
        if self.path == '/session/status':
            return self.send({})
        if self.path == '/event':
            events.put(None)
            events = outgoing = Queue()
            self.send_response(200)
            self.send_header('Content-Type', 'text/event-stream')
            self.end_headers()
            outgoing.put(dict(type='server.connected', properties={}))
            while (event := outgoing.get()) is not None:
                self.wfile.write(b'data: ' + json.dumps(event).encode() + b'\r\n\r\n')
            return
        if self.path.endswith('/message'):
            return self.send(self.history())
        if self.path == '/session/' + self.sid:
            assert (self.folder / self.sid).is_file()
            return self.send(self.session())
        raise AssertionError(self.path)

    def do_POST(self):
        global closed_session
        self.setup_request()
        data = json.loads(self.rfile.read(int(self.headers['Content-Length'])))
        if self.path == '/instance/dispose':
            closed_session = 'w'
            return self.send(not refuse_close)
        if self.path == '/session':
            self.sid = 'a'
            if (home / 'alternate-session').exists():
                (home / 'alternate-session').unlink()
                self.sid = 'w'
            if (self.folder / self.sid).exists():
                self.sid = token()
            self.save([])
            return self.send(self.session())
        if self.path.endswith('/fork'):
            history = self.history()
            if 'messageID' in data:
                history = history[:next(i for i, m in enumerate(history) if m['info']['id'] == data['messageID'])]
            self.sid = 'child_' + token()
            copied = {}
            for m in history:
                info = m['info']
                copied[info['id']] = new = token()
                info.update(id=new, sessionID=self.sid)
                if 'parentID' in info:
                    info['parentID'] = copied[info['parentID']]
                for p in m['parts']:
                    p.update(sessionID=self.sid, messageID=new, id=token())
            self.save(history)
            return self.send(self.session())
        if self.path.endswith('/abort'):
            abort.set()
            return self.send(True)
        if self.path.startswith(('/permission/', '/question/')):
            answers.put(data)
            return self.send(True)
        assert self.path.endswith(('/message', '/summarize'))
        self.start = time.monotonic_ns()
        self.messages = self.history()
        self.resumed = bool(self.messages)
        self.compact = self.path.endswith('/summarize')
        self.model = data if self.compact else data['model']
        self.model = dict(providerID=self.model['providerID'], modelID=self.model['modelID'])
        self.event('session.status', status={'type': 'busy'})
        if self.compact:
            assert data == dict(**self.model, auto=False) and self.resumed
            if not any(p.get('text') == 'echo:missing-summary' for p in self.messages[-1]['parts']):
                self.summary()
            self.event('session.idle')
            return self.send(True)
        assert data['agent'] == 'build' and self.model['providerID'] == 'local'
        text = data['parts'][0]['text']
        assert text != '/compact'
        self.begin_user(data['parts'])
        self.begin_assistant()
        if text == 'auto-compact':
            self.summary()
            self.begin_user([dict(type='text', text='continue')])
            self.begin_assistant()
            self.chunk('visible')
            self.complete()
            self.begin_assistant()
            self.chunk('## Objective and summary')
        elif text == 'empty-acp':
            pass
        elif text in ('null-error', 'both-results'):
            self.event('session.idle')
            return self.send(None if text == 'null-error' else dict(result={}, error={}))
        elif text.endswith('login-expired'):
            self.assistant['info']['error'] = dict(name='ProviderAuthError')
        elif text == 'unavailable-model':
            self.assistant['info']['error'] = dict(name='APIError', data=dict(
                statusCode=400, message='Upstream request failed: Model is unavailable.', responseBody='private-provider-body'))
        elif text.startswith('kavo-perf-'):
            from perf.peer import reply
            if text == 'kavo-perf-cancel':
                self.chunk(text)
                assert abort.wait(5)
                self.assistant['info']['error'] = dict(name='MessageAbortedError')
            else:
                reply(self.start, text, lambda: self.chunk(text))
        else:
            self.prompt(text, data)
        self.complete()
        self.event('session.idle')
        self.send(self.assistant)

    def begin_user(self, parts):
        self.user = token()
        info = dict(id=self.user, sessionID=self.sid, role='user', model=self.model)
        self.event('message.updated', info=info)
        for p in parts:
            p.update(id=token(), messageID=self.user, sessionID=self.sid)
        self.messages.append(dict(info=info, parts=parts))
        self.save(self.messages)

    def begin_assistant(self, summary=False):
        self.mid = token()
        info = dict(id=self.mid, sessionID=self.sid, parentID=self.user, role='assistant', summary=summary, **self.model)
        self.assistant = dict(info=info, parts=[])
        self.event('message.updated', info=info.copy())

    def chunk(self, text):
        if not self.assistant['parts']:
            part = dict(id=token(), messageID=self.mid, sessionID=self.sid, type='text', text='')
            self.assistant['parts'].append(part)
            self.event('message.part.updated', part=part.copy())
        part = self.assistant['parts'][0]
        part['text'] += text
        self.event('message.part.delta', messageID=self.mid, partID=part['id'], field='text', delta=text)

    def complete(self):
        info = self.assistant['info']
        info.update(time=dict(completed=1), finish='stop')
        self.event('message.updated', info=info)
        self.messages.append(self.assistant)
        self.save(self.messages)

    def summary(self):
        self.begin_user([dict(type='compaction', auto=not self.compact)])
        self.begin_assistant(True)
        self.chunk('internal notes')
        self.assistant['info']['tokens'] = dict(output=15000, input=80000)
        self.complete()
        self.event('session.compacted')

    def tool(self, call, tool, status, **args):
        self.event('message.part.updated', part=dict(type='tool', tool=tool, messageID=self.mid,
                   sessionID=self.sid, callID=call, state=dict(status=status, input=args)))

    def request_permission(self, call, permission, **meta):
        self.event('permission.asked', id='per_42', permission=permission, metadata=meta,
                   tool=dict(messageID=self.mid, callID=call))
        return answers.get(timeout=12)['reply']

    def cancel(self, tail):
        assert abort.wait(10)
        pending = home / 'cancel-pending'
        pending.touch(exist_ok=False)
        self.chunk(tail)
        while pending.exists():
            time.sleep(0.01)
        self.assistant['info']['error'] = dict(name='MessageAbortedError')

    def edit_flag(self, text):
        flag = fixture_flag(Path(self.cwd))
        create = text == 'create-flag'
        if not self.resumed and not create:
            with flag.open('x') as f:
                f.write('orange\n')
        assert not flag.is_symlink() and (create or flag.stat().st_nlink == 1 and flag.read_text() == 'orange\n')
        args = dict(filePath=str(flag), content='apple\n')
        self.tool('c', 'write', 'running', **args)
        if text == 'cut-edit':
            self.event('permission.asked', id='per_42', permission='edit', metadata=dict(filepath=str(flag)),
                       tool=dict(messageID=self.mid, callID='c'))
            time.sleep(1)
            os._exit(1)
        forged = text == 'forged-option'
        decision = self.request_permission('other' if forged else 'c', 'edit', filepath=str(flag))
        if text == 'quit-edit':
            assert decision == 'reject'
            self.cancel('approval-tail')
            return
        assert decision == ('once' if self.resumed or create else 'reject')
        if decision == 'once':
            with flag.open('x' if create else 'w') as f:
                f.write('apple\n')
        self.tool('c', 'write', 'completed' if decision == 'once' else 'error', **args)
        return 'cancelled' if forged else decision

    def command_request(self):
        assert permission['edit'] == 'allow' and permission['bash'] == 'ask' and permission['external_directory'] == 'deny'
        flag = fixture_flag(Path(self.cwd))
        assert not flag.is_symlink() and flag.stat().st_nlink == 1 and flag.read_text() == 'apple\n'
        args = dict(filePath='flag.txt', content='pear\n')
        self.tool('edit', 'write', 'running', **args)
        flag.write_text('pear\n')
        self.tool('edit', 'write', 'completed', **args)
        self.tool('cmd', 'bash', 'running', command='bun test')
        assert self.request_permission('cmd', 'bash', command='bun test') == 'once'
        self.tool('cmd', 'bash', 'completed', command='bun test')

    def prompt(self, text, data):
        global prompts, refuse_close
        model = 'local/' + self.model['modelID']
        effort = data.get('variant', '')
        resumed = self.resumed
        session_cwd = self.cwd
        if text in ('attachment-image', '请查看附件。'):
            image = data['parts'][1]
            assert len(data['parts']) == 2 and image['type'] == 'file'
            assert image['mime'] == 'image/png' and image['url'].startswith('data:image/png;base64,iVBOR')
            if text == '请查看附件。':
                assert model == 'local/smart'
                text = '当前模型无法识别这张图片'
            else:
                text = 'image-received'
        if text == 'attachment-followup':
            assert len(data['parts']) == 1 and resumed
        if text.endswith('while-running'):
            assert self.sid.startswith('child_') and 'running-parent' in text and 'stable-parent' not in text
            assert permission['edit'] == permission['bash'] == permission['external_directory'] == 'deny'
            assert [m['parts'][0]['text'] for m in self.messages[:-1]] == ['stable-parent', 'echo:stable-parent']
            (self.folder / 'resumed').touch()
            self.chunk('echo:forked-at-stable-reply')
            return
        if text.endswith('side-opencode'):
            assert self.sid.startswith('child_') and text == 'side-opencode'
            assert [m['parts'][0]['text'] for m in self.messages[:-1]] == ['fresh-opencode', 'echo:fresh-opencode']
            text = 'side-native-ok'
        if text.endswith('branch-opencode'):
            assert self.sid.startswith('child_') and text == 'branch-opencode'
            assert self.messages[-2]['parts'][0]['text'] == 'echo:你好'
            text = 'branch-ok'
        if text.startswith('$inline-check verify'):
            assert text.count('fixture-body-only') == 1 and 'description:' not in text
            text = 'skill-loaded'
        if text.endswith('fresh-opencode'):
            assert not resumed and text == 'fresh-opencode'
            self.assistant['info']['tokens'] = dict(input=9000, output=4000, reasoning=500, cache=dict(read=1000, write=500))
        if text.endswith('continue-moved-opencode'):
            assert not resumed and 'echo:你好' in text
            assert text.endswith('Current user request:\ncontinue-moved-opencode')
            assert Path(session_cwd) == Path.cwd() and Path(session_cwd).name == 'docs'
            text = 'continued-in-docs'
        if text.endswith('after-move'):
            assert resumed and text == 'after-move'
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
            question = dict(header='Colors', question='Which colors?', multiple=True, custom=False,
                            options=[dict(label=v) for v in ('Red', 'Blue')])
            self.event('question.asked', id='que_1', questions=[question])
            answer = answers.get(timeout=10)
            if text == "ask-colors":
                assert answer == dict(answers=[['Red','Blue']])
                text = 'answered'
            else:
                assert answer is None
                text = 'skipped'
        if text == 'auto-command':
            self.command_request()
        elif text == 'full-access':
            assert permission['edit'] == permission['bash'] == permission['external_directory'] == 'allow'
        elif text in ('edit-flag', 'forged-option', 'quit-edit', 'cut-edit', 'create-flag'):
            assert permission['edit'] == permission['bash'] == 'ask' and permission['external_directory'] == 'deny'
            text = self.edit_flag(text)
            if not text:
                return
        else:
            assert permission['edit'] == permission['bash'] == 'ask' and permission['external_directory'] == 'deny'
        prompts += 1
        if text == 'refuse-close':
            refuse_close = True
        if text == 'process-probe':
            if closed_session:
                assert resumed
                events.put(dict(type='message.part.delta', properties=dict(sessionID='old',field='text',delta='late')))
                events.put(dict(type='permission.asked', properties=dict(sessionID='old',id='per_old')))
            text = f'process-{prompts}-{"resume" if resumed else "new"}'
        if text == 'alternate-session':
            (home / 'alternate-session').touch()
        if text == '第二轮':
            assert resumed and model == 'local/smart' and effort == 'high'
        if text == '你好':
            assert not resumed and model == 'local/basic' and not effort
            self.assistant['info']['tokens'] = dict(total=666, output=123)
        if text == '保留原文':
            with open(os.environ['KAVO_LAUNCH_LOG'], 'a') as f:
                print('unexpected', file=f)
        self.chunk('echo:')
        if text == 'quit-stream':
            time.sleep(0.1)
        self.chunk(text)
        if text == 'quit-stream':
            assert not resumed
            self.cancel('-tail')
        if text == 'running-parent':
            start = time.monotonic()
            while not (self.folder / 'resumed').exists():
                assert time.monotonic() - start < 10
                time.sleep(0.02)
        if text == 'hold-terminal':
            time.sleep(1.5)


def serve():
    assert sys.argv[1:] == ['serve', '--pure', '--hostname', '127.0.0.1', '--port', '0']
    assert len(password) >= 24
    with ThreadingTCPServer(('127.0.0.1', 0), Handler) as server:
        server.daemon_threads = True
        if (home / 'version-barrier').exists():
            (home / 'peer-started').write_text(str(os.getpid()))
        print('opencode server listening on http://127.0.0.1:' + str(server.server_address[1]), flush=True)
        server.serve_forever()
