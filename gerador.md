import os
import re
import requests
import psycopg2
from psycopg2.extras import RealDictCursor
from dotenv import load_dotenv
from flask import Flask, render_template, request, jsonify

load_dotenv()

app = Flask(__name__)

API_URL_RENOVACAO = "http://192.168.0.149:3333/api/servico-claro/layout/imagem-proposta"
API_URL_PORTABILIDADE = "http://192.168.0.149:3333/api/servico-claro/layout/imagem-proposta-portabilidade"
API_URL_LINHAS = "http://192.168.0.149:3333/api/servico-claro/layout/imagem-linhas"

DB_CONFIG = {
    "dbname": os.getenv("DB_NAME"),
    "user": os.getenv("DB_USER"),
    "password": os.getenv("DB_PASSWORD"),
    "host": os.getenv("DB_HOST"),
    "port": os.getenv("DB_PORT")
}

def limpar_cnpj(cnpj: str) -> str:
    """Remove qualquer caractere que não seja número do CNPJ."""
    return re.sub(r'\D', '', cnpj)

def buscar_empresa_no_banco(cnpj_limpo: str):
    """
    Busca os dados de uma única empresa no banco de dados.
    """
    conexao = None
    try:
        conexao = psycopg2.connect(**DB_CONFIG)
        cursor = conexao.cursor(cursor_factory=RealDictCursor)
        cnpj_formatado = f"{cnpj_limpo[:2]}.{cnpj_limpo[2:5]}.{cnpj_limpo[5:8]}/{cnpj_limpo[8:12]}-{cnpj_limpo[12:]}"
        query = "SELECT seq_empresa, razao, cnpj FROM omni.empresa WHERE cnpj = %s"
        cursor.execute(query, (cnpj_formatado,))
        empresa = cursor.fetchone()
        cursor.close()
        return empresa
    except psycopg2.Error as erro_bd:
        print(f"Erro BD: {erro_bd}")
        return None
    finally:
        if conexao:
            conexao.close()

def obter_imagem_base64(url_api: str, payload: dict) -> str:
    """
    Realiza o POST na API interna e retorna a string Base64 limpa.
    """
    try:
        resposta = requests.post(url_api, json=payload, timeout=60)
        if resposta.status_code == 200:
            dados_json = resposta.json()
            if dados_json.get("status") is True and "dados" in dados_json:
                base64_string = dados_json["dados"].get("imagem", "")
                if base64_string:
                    if "," in base64_string:
                        base64_string = base64_string.split(",")[1]
                    return base64_string
    except Exception as e:
        print(f"Erro ao obter imagem da API {url_api}: {str(e)}")
    
    return None

@app.route('/')
def index():
    return render_template('index.html')

@app.route('/api/gerar', methods=['POST'])
def gerar_imagens():
    dados_request = request.get_json()
    cnpj = dados_request.get('cnpj', '')
    tipo_proposta = dados_request.get('tipo', 'renovacao')
    
    cnpj_limpo = limpar_cnpj(cnpj)
    
    if len(cnpj_limpo) != 14:
        return jsonify({"erro": "CNPJ inválido. Digite 14 números."}), 400

    empresa = buscar_empresa_no_banco(cnpj_limpo)
    
    if not empresa:
        return jsonify({"erro": "CNPJ não encontrado no banco de dados omni.empresa."}), 404

    payload = {
        "seq_empresa": empresa.get("seq_empresa"),
        "razao": empresa.get("razao"),
        "cnpj": empresa.get("cnpj")
    }

    if tipo_proposta == 'portabilidade':
        url_alvo_proposta = API_URL_PORTABILIDADE
    else:
        url_alvo_proposta = API_URL_RENOVACAO

    base64_proposta = obter_imagem_base64(url_alvo_proposta, payload)
    base64_linhas = obter_imagem_base64(API_URL_LINHAS, payload) 

    if not base64_proposta and not base64_linhas:
        return jsonify({"erro": f"As APIs retornaram erro ou não possuem imagens para este CNPJ (Tipo: {tipo_proposta.capitalize()})."}), 500

    return jsonify({
        "sucesso": True,
        "empresa": empresa.get("razao"),
        "cnpj_limpo": cnpj_limpo,
        "tipo_gerado": tipo_proposta,
        "imagens": {
            "proposta": base64_proposta,
            "linhas": base64_linhas
        }
    })

if __name__ == '__main__':
    app.run(host='0.0.0.0', port=9020, debug=True)


import requests
import base64
import os
import re
import shutil  
import psycopg2
from psycopg2.extras import RealDictCursor
from dotenv import load_dotenv

load_dotenv()

API_URL_PROPOSTA = "http://10.0.0.234:3333/api/servico-claro/layout/imagem-proposta"
API_URL_LINHAS = "http://10.0.0.234:3333/api/servico-claro/layout/imagem-linhas"

PASTA_SAIDA = "layouts_consolidados"

LISTA_CNPJS = [
    '20.821.004/0001-48',
    # '07.585.719/0001-80'
]

DB_CONFIG = {
    "dbname": os.getenv("DB_NAME"),
    "user": os.getenv("DB_USER"),
    "password": os.getenv("DB_PASSWORD"),
    "host": os.getenv("DB_HOST"),
    "port": os.getenv("DB_PORT")
}

def limpar_cnpj(cnpj: str) -> str:
    """
    Higieniza a string do CNPJ, removendo qualquer caractere não numérico.
    """
    return re.sub(r'\D', '', cnpj)

def inicializar_ambiente():
    """
    Refatoração: Verifica se a pasta existe. Se sim, remove-a recursivamente
    e cria uma nova pasta limpa para garantir que não existam arquivos residuais.
    """
    if os.path.exists(PASTA_SAIDA):
        print(f"🧹 Limpando diretório existente: ./{PASTA_SAIDA}")
        try:
            shutil.rmtree(PASTA_SAIDA)
        except Exception as e:
            print(f"⚠️ Erro ao remover diretório antigo: {e}")
            
            
    os.makedirs(PASTA_SAIDA)
    print(f"📁 Novo diretório de saída provisionado: ./{PASTA_SAIDA}")

def buscar_empresas_no_banco(lista_cnpjs: list) -> list:
    """
    Busca seq_empresa, razao e cnpj no PostgreSQL.
    """
    if not lista_cnpjs:
        print("⚠️ A lista de CNPJs de entrada está vazia.")
        return []

    print(f"🔍 Executando query para {len(lista_cnpjs)} CNPJs...")
    empresas_encontradas = []
    conexao = None
    try:
        conexao = psycopg2.connect(**DB_CONFIG)
        cursor = conexao.cursor(cursor_factory=RealDictCursor)
        query = "SELECT seq_empresa, razao, cnpj FROM omni.empresa WHERE cnpj = ANY(%s)"
        cursor.execute(query, (lista_cnpjs,))
        empresas_encontradas = cursor.fetchall()
        cursor.close()
    except psycopg2.Error as erro_bd:
        print(f"❌ Falha no banco: {erro_bd}")
    finally:
        if conexao: conexao.close()
    return empresas_encontradas

def baixar_e_salvar_imagem(url_api: str, payload: dict, caminho_arquivo: str, nome_servico: str) -> bool:
    """
    Realiza o POST, decodifica o Base64 e salva o PNG.
    """
    try:
        resposta = requests.post(url_api, json=payload, timeout=60)
        if resposta.status_code == 200:
            dados_json = resposta.json()
            if dados_json.get("status") is True and "dados" in dados_json:
                base64_string = dados_json["dados"].get("imagem", "")
                if base64_string:
                    if "," in base64_string:
                        base64_string = base64_string.split(",")[1]
                    
                    imagem_bytes = base64.b64decode(base64_string)
                    with open(caminho_arquivo, "wb") as arquivo_png:
                        arquivo_png.write(imagem_bytes)
                    print(f"    ✅ [{nome_servico}] Salvo: {caminho_arquivo}")
                    return True
        print(f"    ❌ [{nome_servico}] Erro na API ou Base64 ausente.")
        return False
    except Exception as e:
        print(f"    ⚠️ [{nome_servico}] Exceção: {str(e)}")
        return False

def processar_layout_completo():
    """
    Orquestra o fluxo: limpa ambiente -> busca banco -> baixa arquivos.
    """
    print("=" * 80)
    print("🚀 INICIANDO GERAÇÃO CONSOLIDADA DE LAYOUTS")
    print("=" * 80)
    inicializar_ambiente()
    
    empresas_para_processar = buscar_empresas_no_banco(LISTA_CNPJS)

    if not empresas_para_processar:
        print("🛑 Ausência de dados. Encerrando.")
        return

    metricas = {"proposta_sucesso": 0, "proposta_erro": 0, "linhas_sucesso": 0, "linhas_erro": 0}

    for empresa in empresas_para_processar:
        cnpj_limpo = limpar_cnpj(empresa.get("cnpj"))
        payload = {
            "seq_empresa": empresa.get("seq_empresa"),
            "razao": empresa.get("razao"),
            "cnpj": empresa.get("cnpj")
        }

        caminho_p = os.path.join(PASTA_SAIDA, f"{cnpj_limpo}_proposta.png")
        if baixar_e_salvar_imagem(API_URL_PROPOSTA, payload, caminho_p, "PROPOSTA"):
            metricas["proposta_sucesso"] += 1
        else:
            metricas["proposta_erro"] += 1

        caminho_l = os.path.join(PASTA_SAIDA, f"{cnpj_limpo}_linhas.png")
        if baixar_e_salvar_imagem(API_URL_LINHAS, payload, caminho_l, "LINHAS"):
            metricas["linhas_sucesso"] += 1
        else:
            metricas["linhas_erro"] += 1

    print("\n" + "=" * 80)
    print("📈 RELATÓRIO FINAL")
    print(f"  🖼️  PROPOSTAS: {metricas['proposta_sucesso']} OK / {metricas['proposta_erro']} Falhas")
    print(f"  📱 LINHAS:    {metricas['linhas_sucesso']} OK / {metricas['linhas_erro']} Falhas")
    print("=" * 80)

if __name__ == "__main__":
    processar_layout_completo()
<!doctype html>
<html lang="pt-BR">
  <head>
    <meta charset="UTF-8" />
    <meta name="viewport" content="width=device-width, initial-scale=1.0" />
    <title>Gerador de Layouts - Claro</title>
    <link
      href="https://cdn.jsdelivr.net/npm/bootstrap@5.3.0/dist/css/bootstrap.min.css"
      rel="stylesheet"
    />
    <style>
      body {
        background-color: #f4f6f9;
        padding-top: 40px;
      }
      .card-img-top {
        max-height: 400px;
        object-fit: contain;
        background-color: #e9ecef;
        padding: 10px;
      }
      #loading {
        display: none;
      }
      #resultados {
        display: none;
      }
      #painelFormulario {
        display: none;
        animation: fadeIn 0.4s ease-in-out;
      }
      @keyframes fadeIn {
        from {
          opacity: 0;
          transform: translateY(-10px);
        }
        to {
          opacity: 1;
          transform: translateY(0);
        }
      }
      .btn-group-toggle label {
        font-weight: bold;
        letter-spacing: 0.5px;
        transition: all 0.3s ease;
      }
    </style>
  </head>
  <body>
    <div class="container">
      <div class="row justify-content-center">
        <div class="col-md-8">
          <div class="card shadow-sm mb-4 border-0">
            <div class="card-header bg-primary text-white text-center py-3">
              <h4 class="mb-0 fw-bold">Gerador de Layouts Claro</h4>
            </div>
            <div class="card-body p-4">
              <form id="formCnpj">
                <div class="mb-4 text-center">
                  <label class="form-label d-block text-muted fw-bold mb-3"
                    >Passo 1: Selecione o tipo de layout</label
                  >
                  <div
                    class="btn-group w-100 btn-group-toggle"
                    role="group"
                    aria-label="Tipo de Proposta"
                  >
                    <input
                      type="radio"
                      class="btn-check"
                      name="tipoProposta"
                      id="radioRenovacao"
                      value="renovacao"
                      autocomplete="off"
                    />
                    <label
                      class="btn btn-outline-primary p-3 shadow-sm"
                      for="radioRenovacao"
                      >🔄 Renovação</label
                    >
                    <input
                      type="radio"
                      class="btn-check"
                      name="tipoProposta"
                      id="radioPortabilidade"
                      value="portabilidade"
                      autocomplete="off"
                    />
                    <label
                      class="btn btn-outline-primary p-3 shadow-sm"
                      for="radioPortabilidade"
                      >📱 Portabilidade</label
                    >
                  </div>
                </div>

                <div id="painelFormulario">
                  <hr class="text-muted my-4" />
                  <div class="mb-4">
                    <label
                      for="cnpjInput"
                      class="form-label text-primary fw-bold"
                      >Passo 2: Digite o CNPJ da Empresa</label
                    >
                    <input
                      type="text"
                      class="form-control form-control-lg text-center shadow-sm"
                      id="cnpjInput"
                      placeholder="Ex: 20.821.004/0001-48"
                      required
                    />
                  </div>

                  <button
                    type="submit"
                    class="btn btn-primary btn-lg w-100 shadow"
                    id="btnGerar"
                  >
                    ⚙️ Gerar Imagens
                  </button>
                </div>
              </form>
            </div>
          </div>

          <div
            id="alertaErro"
            class="alert alert-danger d-none shadow-sm text-center fw-bold"
            role="alert"
          ></div>

          <div id="loading" class="text-center mb-4">
            <div
              class="spinner-border text-primary"
              role="status"
              style="width: 3rem; height: 3rem"
            >
              <span class="visually-hidden">Carregando...</span>
            </div>
            <h5 class="mt-3 text-primary fw-bold">
              Processando e baixando imagens da API. Aguarde...
            </h5>
          </div>
        </div>
      </div>

      <div id="resultados" class="row">
        <h4 class="text-center mb-4 text-primary" id="nomeEmpresa"></h4>

        <div class="col-md-6 mb-4" id="cardProposta">
          <div class="card shadow-sm h-100 border-0">
            <div
              class="card-header bg-dark text-white text-center fw-bold"
              id="tituloCardProposta"
            >
              Layout: Proposta
            </div>
            <img
              id="imgProposta"
              src=""
              class="card-img-top"
              alt="Imagem da Proposta"
            />
            <div
              class="card-body text-center d-flex flex-column justify-content-end bg-light"
            >
              <a
                id="downloadProposta"
                href="#"
                class="btn btn-success w-100 btn-lg shadow-sm"
              >
                ⬇️ Baixar Proposta
              </a>
            </div>
          </div>
        </div>

        <div class="col-md-6 mb-4" id="cardLinhas">
          <div class="card shadow-sm h-100 border-0">
            <div class="card-header bg-dark text-white text-center fw-bold">
              Layout: Linhas
            </div>
            <img
              id="imgLinhas"
              src=""
              class="card-img-top"
              alt="Imagem de Linhas"
            />
            <div
              class="card-body text-center d-flex flex-column justify-content-end bg-light"
            >
              <a
                id="downloadLinhas"
                href="#"
                class="btn btn-success w-100 btn-lg shadow-sm"
              >
                ⬇️ Baixar Linhas
              </a>
            </div>
          </div>
        </div>
      </div>
    </div>

    <script>
      document.addEventListener("DOMContentLoaded", function () {
        const botoesTipo = document.querySelectorAll(
          'input[name="tipoProposta"]',
        );
        const painelFormulario = document.getElementById("painelFormulario");
        const inputCnpj = document.getElementById("cnpjInput");

        botoesTipo.forEach((botao) => {
          botao.addEventListener("change", function () {
            if (this.checked) {
              painelFormulario.style.display = "block";
              inputCnpj.focus();
            }
          });
        });
      });

      document
        .getElementById("formCnpj")
        .addEventListener("submit", async function (e) {
          e.preventDefault();

          const cnpj = document.getElementById("cnpjInput").value;
          const tipoSelecionado = document.querySelector(
            'input[name="tipoProposta"]:checked',
          ).value;
          const btnGerar = document.getElementById("btnGerar");
          const loading = document.getElementById("loading");
          const resultados = document.getElementById("resultados");
          const alertaErro = document.getElementById("alertaErro");

          alertaErro.classList.add("d-none");
          resultados.style.display = "none";
          btnGerar.disabled = true;
          loading.style.display = "block";

          try {
            const response = await fetch("/api/gerar", {
              method: "POST",
              headers: { "Content-Type": "application/json" },
              body: JSON.stringify({
                cnpj: cnpj,
                tipo: tipoSelecionado,
              }),
            });

            const data = await response.json();

            if (!response.ok) {
              throw new Error(
                data.erro || "Erro desconhecido ao processar requisição.",
              );
            }

            const tipoLabel =
              data.tipo_gerado === "portabilidade"
                ? "PORTABILIDADE"
                : "RENOVAÇÃO";
            document.getElementById("nomeEmpresa").innerHTML =
              `<span class="text-dark">Razão Social:</span> ${data.empresa} <br><span class="badge bg-primary mt-2 shadow-sm">PROPOSTA DE ${tipoLabel}</span>`;

            document.getElementById("tituloCardProposta").innerText =
              `Layout: Proposta (${tipoLabel})`;

            const cardProposta = document.getElementById("cardProposta");
            if (data.imagens.proposta) {
              const urlBase64Proposta = `data:image/png;base64,${data.imagens.proposta}`;
              document.getElementById("imgProposta").src = urlBase64Proposta;

              const btnDownProposta =
                document.getElementById("downloadProposta");
              btnDownProposta.href = urlBase64Proposta;
              btnDownProposta.download = `${data.cnpj_limpo}_proposta_${data.tipo_gerado}.png`;
              cardProposta.style.display = "block";
            } else {
              cardProposta.style.display = "none";
            }

            const cardLinhas = document.getElementById("cardLinhas");
            if (data.imagens.linhas) {
              const urlBase64Linhas = `data:image/png;base64,${data.imagens.linhas}`;
              document.getElementById("imgLinhas").src = urlBase64Linhas;

              const btnDownLinhas = document.getElementById("downloadLinhas");
              btnDownLinhas.href = urlBase64Linhas;
              btnDownLinhas.download = `${data.cnpj_limpo}_linhas_${data.tipo_gerado}.png`;
              cardLinhas.style.display = "block";
            } else {
              cardLinhas.style.display = "none";
            }

            resultados.style.display = "flex";
          } catch (error) {
            alertaErro.innerText = error.message;
            alertaErro.classList.remove("d-none");
          } finally {
            btnGerar.disabled = false;
            loading.style.display = "none";
          }
        });
    </script>
  </body>
</html>
certifi==2026.2.25
charset-normalizer==3.4.7
dotenv==0.9.9
et_xmlfile==2.0.0
idna==3.11
numpy==2.4.4
openpyxl==3.1.5
pandas==3.0.2
psycopg2==2.9.11
psycopg2-binary==2.9.11
python-dateutil==2.9.0.post0
python-dotenv==1.2.2
requests==2.33.1
six==1.17.0
urllib3==2.6.3
flask==3.0.0

