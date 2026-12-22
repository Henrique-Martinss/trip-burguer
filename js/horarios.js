/* ============================================================
   TRIP BURGUER — Sistema de Horários de Funcionamento
   ============================================================ */

// Horários de funcionamento automáticos
const HORARIOS_FUNCIONAMENTO = {
    // Dia da semana: 0 = domingo, 1 = segunda, ..., 6 = sábado
    0: { // DOMINGO
        periodos: [
            { inicio: 11, inicioMin: 0, fim: 14, fimMin: 0 },    // 11h-14h
            { inicio: 18, inicioMin: 30, fim: 23, fimMin: 30 }    // 18h30-23h30
        ]
    },
    1: { // SEGUNDA
        periodos: [
            { inicio: 11, inicioMin: 0, fim: 14, fimMin: 0 },    // 11h-14h
            { inicio: 18, inicioMin: 30, fim: 23, fimMin: 30 }    // 18h30-23h30
        ]
    },
    2: { // TERÇA
        periodos: [
            { inicio: 11, inicioMin: 0, fim: 14, fimMin: 0 },    // 11h-14h
            { inicio: 18, inicioMin: 30, fim: 23, fimMin: 30 }    // 18h30-23h30
        ]
    },
    3: { // QUARTA
        periodos: [
            { inicio: 11, inicioMin: 0, fim: 14, fimMin: 0 },    // 11h-14h
            { inicio: 18, inicioMin: 30, fim: 23, fimMin: 30 }    // 18h30-23h30
        ]
    },
    4: { // QUINTA
        periodos: [
            { inicio: 11, inicioMin: 0, fim: 14, fimMin: 0 },    // 11h-14h
            { inicio: 18, inicioMin: 30, fim: 23, fimMin: 30 }    // 18h30-23h30
        ]
    },
    5: { // SEXTA
        periodos: [
            { inicio: 11, inicioMin: 0, fim: 14, fimMin: 0 },    // 11h-14h
            { inicio: 20, inicioMin: 0, fim: 4, fimMin: 0 }       // 20h-04h
        ]
    },
    6: { // SÁBADO
        periodos: [
            { inicio: 20, inicioMin: 0, fim: 4, fimMin: 0 }       // 20h-04h
        ]
    }
};

/**
 * Verifica se a loja está aberta no horário atual.
 * Período que cruza a meia-noite (ex.: sábado 20h-04h) vale também
 * nas primeiras horas do dia seguinte.
 * @param {Date} [agora] - momento a verificar (padrão: agora)
 * @returns {Object} { aberto: boolean, periodo: string }
 */
function verificarSeAberto(agora = new Date()) {
    const diaSemana = agora.getDay();
    const agoraEmMinutos = agora.getHours() * 60 + agora.getMinutes();

    const formatarPeriodo = periodo =>
        `${String(periodo.inicio).padStart(2, '0')}:${String(periodo.inicioMin).padStart(2, '0')} - ${String(periodo.fim).padStart(2, '0')}:${String(periodo.fimMin).padStart(2, '0')}`;

    // Madrugada: período de ontem que cruza a meia-noite ainda está valendo
    const horarioOntem = HORARIOS_FUNCIONAMENTO[(diaSemana + 6) % 7];
    if (horarioOntem) {
        for (const periodo of horarioOntem.periodos) {
            const cruzaMeiaNoite = periodo.fim * 60 + periodo.fimMin <= periodo.inicio * 60 + periodo.inicioMin;
            if (cruzaMeiaNoite && agoraEmMinutos < periodo.fim * 60 + periodo.fimMin) {
                return { aberto: true, periodo: formatarPeriodo(periodo) };
            }
        }
    }

    const horarioDia = HORARIOS_FUNCIONAMENTO[diaSemana];
    if (horarioDia) {
        for (const periodo of horarioDia.periodos) {
            const inicioEmMinutos = periodo.inicio * 60 + periodo.inicioMin;
            const fimEmMinutos = periodo.fim * 60 + periodo.fimMin;
            const cruzaMeiaNoite = fimEmMinutos <= inicioEmMinutos;
            const dentro = cruzaMeiaNoite
                ? agoraEmMinutos >= inicioEmMinutos
                : agoraEmMinutos >= inicioEmMinutos && agoraEmMinutos < fimEmMinutos;
            if (dentro) {
                return { aberto: true, periodo: formatarPeriodo(periodo) };
            }
        }
    }

    return { aberto: false, periodo: 'Fechado' };
}

/**
 * Obter próximo horário de abertura (sempre um horário futuro)
 * @param {Date} [agora] - momento de referência (padrão: agora)
 * @returns {string}
 */
function obterProximoHorarioAbertura(agora = new Date()) {
    const diasSemana = ['Domingo', 'Segunda', 'Terça', 'Quarta', 'Quinta', 'Sexta', 'Sábado'];

    for (let i = 0; i < 8; i++) {
        const data = new Date(agora.getFullYear(), agora.getMonth(), agora.getDate() + i);
        const horarioDia = HORARIOS_FUNCIONAMENTO[data.getDay()];
        if (!horarioDia) continue;

        const periodos = [...horarioDia.periodos]
            .sort((a, b) => (a.inicio * 60 + a.inicioMin) - (b.inicio * 60 + b.inicioMin));

        for (const periodo of periodos) {
            const abertura = new Date(data.getFullYear(), data.getMonth(), data.getDate(), periodo.inicio, periodo.inicioMin);
            if (abertura > agora) {
                const hora = String(periodo.inicio).padStart(2, '0');
                const min = String(periodo.inicioMin).padStart(2, '0');
                if (i === 0) return `Hoje às ${hora}:${min}`;
                if (i === 1) return `Amanhã às ${hora}:${min}`;
                return `${diasSemana[data.getDay()]} às ${hora}:${min}`;
            }
        }
    }

    return 'Próximo horário não disponível';
}
