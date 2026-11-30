const express = require("express"); // Importa o Express
const path = require("path"); // Importa o módulo de caminhos do Node.js
const bodyParser = require("body-parser"); // Recebe os dados dos formulários

const mongodb = require("mongodb"); // Importa o MongoDB
const crypto = require("crypto"); // Protege as senhas e identifica as sessões

const app = express(); // Cria a aplicação

// Disponibiliza as páginas HTML, CSS, JavaScript e imagens
app.use(express.static(path.join(__dirname, "public")));

// Permite receber os dados enviados pelo método POST
app.use(bodyParser.urlencoded({ extended: false }));
app.use(bodyParser.json());

// Configura o EJS e a pasta de páginas dinâmicas
app.set("view engine", "ejs");
app.set("views", path.join(__dirname, "views"));

// Banco de dados do blog (LAB 9)
const MongoClient = mongodb.MongoClient;
const uri = process.env.MONGODB_URI || "mongodb://127.0.0.1:27017";
const client = new MongoClient(uri, { useNewUrlParser: true, serverSelectionTimeoutMS: 5000 });
const dbo = client.db("lab9");
const posts = dbo.collection("posts");

// Lista que armazena os usuários enquanto o servidor estiver ligado
// Exemplo didático: utilizar apenas senhas fictícias.
const usuarios = [];

// Ao acessar o endereço principal, abre a página de projetos
app.get("/", function (requisicao, resposta) {
    resposta.redirect("/Página-projetos/projects.html");
});

// GET: abre a página de cadastro
app.get("/cadastra", function (requisicao, resposta) {
    resposta.sendFile(path.join(__dirname, "public", "Página-login-cadastro", "Cadastro.html"));
});

// GET: abre a página de login
app.get("/login", function (requisicao, resposta) {
    resposta.sendFile(path.join(__dirname, "public", "Página-login-cadastro", "Login.html"));
});

// POST: recebe e armazena os dados do cadastro
app.post("/cadastra", function (requisicao, resposta) {
    let nome = requisicao.body.nome;
    let usuario = requisicao.body.usuario;
    let senha = requisicao.body.senha;

    let sucesso = false;
    let mensagem = "Preencha todos os campos corretamente.";

    if (typeof nome === "string" && typeof usuario === "string" && typeof senha === "string") {
        nome = nome.trim();
        usuario = usuario.trim();

        if (nome !== "" && usuario !== "" && senha.trim() !== "") {
            let cadastrado = false;

            for (let i = 0; i < usuarios.length; i++) {
                if (usuarios[i].usuario === usuario) {
                    cadastrado = true;
                }
            }

            if (cadastrado) {
                mensagem = "Este usuário já está cadastrado.";
            } else {
                usuarios.push({ nome: nome, usuario: usuario, senha: senha });
                sucesso = true;
                mensagem = "Cadastro realizado com sucesso! Faça seu login.";
            }
        }
    }

    resposta.render("resposta", { titulo: "Status do cadastro", sucesso: sucesso, mensagem: mensagem });
});

// POST: verifica se o usuário e a senha correspondem ao cadastro
app.post("/login", function (requisicao, resposta) {
    let usuario = requisicao.body.usuario;
    let senha = requisicao.body.senha;
    let sucesso = false;
    let mensagem = "Usuário ou senha incorretos.";

    if (typeof usuario === "string" && typeof senha === "string") {
        usuario = usuario.trim();

        for (let i = 0; i < usuarios.length; i++) {
            if (usuarios[i].usuario === usuario && usuarios[i].senha === senha) {
                sucesso = true;
                mensagem = "Login realizado com sucesso! Bem-vindo(a), " + usuarios[i].nome + "!";
                break;
            }
        }
    }

    // Envia o resultado para o template resposta.ejs
    resposta.render("resposta", { titulo: "Status do login", sucesso: sucesso, mensagem: mensagem });
});

// LAB 9 - READ: busca todos os posts e envia para o EJS
app.get("/blog", function (requisicao, resposta) {
    posts.find({}).sort({ _id: 1 }).toArray(function (erro, itens) {
        if (erro) {
            console.log(erro);
            resposta.status(500).send("Erro ao buscar os posts. Verifique a conexão com o MongoDB.");
        } else {
            resposta.render("blog", { posts: itens });
        }
    });
});

// GET: abre o formulário de cadastro de posts
app.get("/cadastrar_post", function (requisicao, resposta) {
    resposta.sendFile(path.join(__dirname, "public", "Página-blog", "cadastrar_post.html"));
});

// LAB 9 - CREATE: recebe os dados do formulário e salva no banco
app.post("/cadastrar_post", function (requisicao, resposta) {
    let titulo = requisicao.body.titulo;
    let resumo = requisicao.body.resumo;
    let conteudo = requisicao.body.conteudo;

    if (typeof titulo !== "string" || typeof resumo !== "string" ||
        typeof conteudo !== "string" || !titulo.trim() ||
        !resumo.trim() || !conteudo.trim()) {
        return resposta.status(400).send("Preencha todos os campos do post.");
    }

    let dados = { titulo: titulo.trim(), resumo: resumo.trim(), conteudo: conteudo.trim() };

    posts.insertOne(dados, function (erro) {
        if (erro) {
            console.log(erro);
            resposta.status(500).send("Erro ao cadastrar o post. Verifique a conexão com o MongoDB.");
        } else {
            resposta.render("post_cadastrado");
        }
    });
});

// LAB 10 - Sistema de venda de carros
const bancoCarros = client.db("lab10");
const usuariosCarros = bancoCarros.collection("usuarios");
const carros = bancoCarros.collection("carros");
const sessoes = new Map();

// Funções auxiliares do LAB 10
function erroBanco(erro, resposta) {
    console.log(erro);
    resposta.status(500).send("Erro no banco de dados. Verifique a conexão com o MongoDB.");
}

function texto(valor) {
    return typeof valor === "string" ? valor.trim() : "";
}

// Guarda a senha protegida, em vez de guardar a senha original.
function protegerSenha(senha, sal) {
    return crypto.scryptSync(senha, sal, 64).toString("hex");
}

function usuarioLogado(requisicao) {
    let cookie = (requisicao.headers.cookie || "").split(";").find(function (item) {
        return item.trim().startsWith("sessao_carros=");
    });
    if (!cookie) return null;
    let token = cookie.trim().split("=")[1];
    let sessao = sessoes.get(token);
    if (!sessao || sessao.validade < Date.now()) {
        sessoes.delete(token);
        return null;
    }
    return sessao;
}

// Apenas quem efetuou login pode acessar as operações de gerência.
function exigirLogin(requisicao, resposta, proximo) {
    if (!usuarioLogado(requisicao)) return resposta.redirect("/carros/login");
    proximo();
}

function dadosCarro(corpo) {
    let marca = texto(corpo.marca);
    let modelo = texto(corpo.modelo);
    let ano = Number(corpo.ano);
    let quantidade = Number(corpo.qtde_disponivel);

    if (!marca || !modelo || !texto(corpo.ano) || !texto(corpo.qtde_disponivel) ||
        !Number.isSafeInteger(ano) || ano < 1886 || ano > 9999 ||
        !Number.isSafeInteger(quantidade) || quantidade < 0) return null;

    return { marca: marca, modelo: modelo, ano: ano, qtde_disponivel: quantidade };
}

function idCarro(valor) {
    if (typeof valor !== "string" || !/^[a-fA-F0-9]{24}$/.test(valor)) return null;
    return new mongodb.ObjectId(valor);
}

// READ - lista pública de carros e suas quantidades.
app.get("/carros", function (requisicao, resposta) {
    carros.find({}).sort({ _id: 1 }).toArray(function (erro, itens) {
        if (erro) return erroBanco(erro, resposta);
        resposta.render("carros", { carros: itens, usuario: usuarioLogado(requisicao) });
    });
});

// Cadastro e login de usuários do sistema de carros.
app.get("/carros/cadastro", function (requisicao, resposta) {
    resposta.render("cadastro_carros", { mensagem: "" });
});

app.post("/carros/cadastro", function (requisicao, resposta) {
    let nome = texto(requisicao.body.nome);
    let login = texto(requisicao.body.login);
    let senha = texto(requisicao.body.senha);
    if (!nome || !login || !senha || senha.length > 128) {
        return resposta.status(400).render("cadastro_carros", { mensagem: "Preencha todos os campos (senha até 128 caracteres)." });
    }

    let sal = crypto.randomBytes(16).toString("hex");
    let dados = { nome: nome, login: login, senha: protegerSenha(senha, sal), sal: sal };

    // O índice único impede dois cadastros com o mesmo login.
    usuariosCarros.createIndex({ login: 1 }, { unique: true }, function (erro) {
        if (erro) return erroBanco(erro, resposta);
        // CREATE - registra o usuário no MongoDB.
        usuariosCarros.insertOne(dados, function (erro) {
            if (erro && erro.code === 11000) {
                return resposta.status(409).render("cadastro_carros", { mensagem: "Este login já está cadastrado." });
            }
            if (erro) return erroBanco(erro, resposta);
            resposta.render("login_carros", { mensagem: "Usuário cadastrado! Faça seu login." });
        });
    });
});

app.get("/carros/login", function (requisicao, resposta) {
    if (usuarioLogado(requisicao)) return resposta.redirect("/carros/gerencia");
    resposta.render("login_carros", { mensagem: "" });
});

app.post("/carros/login", function (requisicao, resposta) {
    let login = texto(requisicao.body.login);
    let senha = texto(requisicao.body.senha);
    if (!login || !senha || senha.length > 128) {
        return resposta.status(400).render("login_carros", { mensagem: "Preencha login e senha." });
    }
    // READ - busca o usuário pelo login e compara a senha protegida.
    usuariosCarros.find({ login: login }).toArray(function (erro, itens) {
        if (erro) return erroBanco(erro, resposta);
        if (itens.length === 0 || protegerSenha(senha, itens[0].sal) !== itens[0].senha) {
            return resposta.status(401).render("login_carros", { mensagem: "Login ou senha incorretos." });
        }
        let token = crypto.randomBytes(32).toString("hex");
        sessoes.set(token, { nome: itens[0].nome, validade: Date.now() + 8 * 60 * 60 * 1000 });
        resposta.cookie("sessao_carros", token, { httpOnly: true, sameSite: "strict", maxAge: 8 * 60 * 60 * 1000 });
        resposta.redirect("/carros/gerencia");
    });
});

app.post("/carros/sair", function (requisicao, resposta) {
    let cookie = (requisicao.headers.cookie || "").split(";").find(function (item) {
        return item.trim().startsWith("sessao_carros=");
    });
    if (cookie) sessoes.delete(cookie.trim().split("=")[1]);
    resposta.clearCookie("sessao_carros");
    resposta.redirect("/carros");
});

// READ - mostra todos os carros na página de gerência.
app.get("/carros/gerencia", exigirLogin, function (requisicao, resposta) {
    carros.find({}).sort({ _id: 1 }).toArray(function (erro, itens) {
        if (erro) return erroBanco(erro, resposta);
        resposta.render("gerencia_carros", { carros: itens, usuario: usuarioLogado(requisicao) });
    });
});

app.get("/carros/cadastrar", exigirLogin, function (requisicao, resposta) {
    resposta.render("form_carro", { carro: null });
});

// CREATE - cadastra um novo carro.
app.post("/carros/cadastrar", exigirLogin, function (requisicao, resposta) {
    let dados = dadosCarro(requisicao.body);
    if (!dados) return resposta.status(400).send("Dados inválidos. Verifique ano e quantidade.");
    carros.insertOne(dados, function (erro) {
        if (erro) return erroBanco(erro, resposta);
        resposta.redirect("/carros/gerencia");
    });
});

// READ - encontra o carro escolhido para preencher o formulário de edição.
app.get("/carros/atualizar/:id", exigirLogin, function (requisicao, resposta) {
    let id = idCarro(requisicao.params.id);
    if (!id) return resposta.status(400).send("Identificador inválido.");
    carros.find({ _id: id }).toArray(function (erro, itens) {
        if (erro) return erroBanco(erro, resposta);
        if (itens.length === 0) return resposta.status(404).send("Carro não encontrado.");
        resposta.render("form_carro", { carro: itens[0] });
    });
});

// UPDATE - atualiza marca, modelo, ano e quantidade do carro escolhido.
// Aula 12: async, await, try/catch, $set e matchedCount.
app.post("/carros/atualizar/:id", exigirLogin, async function (requisicao, resposta) {
    let id = idCarro(requisicao.params.id);
    let dados = dadosCarro(requisicao.body);
    if (!id || !dados) return resposta.status(400).send("Dados inválidos.");

    try {
        var filtro = { _id: id };
        var novosDados = { $set: dados };
        const resultado = await carros.updateOne(filtro, novosDados);

        if (resultado.matchedCount === 0) {
            resposta.status(404).send("Carro não encontrado.");
        } else {
            resposta.redirect("/carros/gerencia");
        }
    } catch (erro) {
        erroBanco(erro, resposta);
    }
});

// UPDATE - vende uma unidade somente quando existe estoque.
app.post("/carros/vender/:id", exigirLogin, async function (requisicao, resposta) {
    let id = idCarro(requisicao.params.id);
    if (!id) return resposta.status(400).send("Identificador inválido.");

    try {
        // $gt exige estoque maior que zero; $inc diminui uma unidade.
        var filtro = { _id: id, qtde_disponivel: { $gt: 0 } };
        var novosDados = { $inc: { qtde_disponivel: -1 } };
        const resultado = await carros.updateOne(filtro, novosDados);

        if (resultado.matchedCount === 0) {
            resposta.status(409).render("aviso_carros", { mensagem: "Esgotado ou carro não encontrado." });
        } else {
            resposta.redirect("/carros/gerencia");
        }
    } catch (erro) {
        erroBanco(erro, resposta);
    }
});

// DELETE - remove o carro selecionado do banco de dados.
// Aula 12: async, await, try/catch e deletedCount.
app.post("/carros/remover/:id", exigirLogin, async function (requisicao, resposta) {
    let id = idCarro(requisicao.params.id);
    if (!id) return resposta.status(400).send("Identificador inválido.");

    try {
        var filtro = { _id: id };
        const resultado = await carros.deleteOne(filtro);

        if (resultado.deletedCount === 0) {
            resposta.status(404).send("Carro não encontrado.");
        } else {
            resposta.redirect("/carros/gerencia");
        }
    } catch (erro) {
        erroBanco(erro, resposta);
    }
});

// Inicia o servidor na porta 80 e permite acesso pela rede local
app.listen(80, "0.0.0.0", function () {
    console.log("Servidor rodando na porta 80!");
});
