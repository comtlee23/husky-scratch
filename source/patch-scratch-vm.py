# npm ci 후 node_modules/scratch-vm 에 적용하는 패치
# 1) 프로젝트 파일에 저장된 허스키렌즈 확장 주소를 항상 이 사이트의 파일로 바꿈
# 2) 같은 확장 URL을 동시에 두 번 불러오지 않도록 함
import sys
b = (sys.argv[1] if len(sys.argv) > 1 else '.') + '/node_modules/scratch-vm/src/'
p = b + 'virtual-machine.js'; s = open(p).read()
old = """                let url = extensionURLs.get(extensionID);
                if (!url && Object"""
assert old in s
s = s.replace(old, """                let url = extensionURLs.get(extensionID);
                // 학교용: 허스키렌즈 확장은 항상 이 사이트의 파일을 쓴다
                if (extensionID === 'huskylens' && typeof location !== 'undefined') {
                    url = new URL('../extensions/huskylens.js', location.href).href;
                }
                if (!url && Object""")
open(p, 'w').write(s)
p = b + 'extension-support/extension-manager.js'; s = open(p).read()
old = """    async loadExtensionURL (extensionURL) {
        if (this.isBuiltinExtension(extensionURL)) {"""
assert old in s
s = s.replace(old, """    loadExtensionURL (extensionURL) {
        // 학교용: 같은 URL을 동시에 두 번 불러오지 않도록 진행 중인 요청을 공유
        if (!this._inFlightURLs) this._inFlightURLs = new Map();
        if (this._inFlightURLs.has(extensionURL)) return this._inFlightURLs.get(extensionURL);
        const promise = this._loadExtensionURL(extensionURL);
        this._inFlightURLs.set(extensionURL, promise);
        const clear = () => this._inFlightURLs.delete(extensionURL);
        promise.then(clear, clear);
        return promise;
    }

    async _loadExtensionURL (extensionURL) {
        if (this.isBuiltinExtension(extensionURL)) {""")
open(p, 'w').write(s)
print('patched')
