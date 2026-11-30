"use client";

import { useEffect, useState } from "react";

type Props = {
    mensagem?: string;
};

export default function KidyDataLoading({
    mensagem = "Consultando informacoes..."
}: Props) {

    const [segundos, setSegundos] = useState(0);

    useEffect(() => {
        const inicio = Date.now();

        const timer = window.setInterval(() => {
            setSegundos(
                Math.floor((Date.now() - inicio) / 1000)
            );
        }, 250);

        return () => window.clearInterval(timer);
    }, []);

    const tempo =
        String(Math.floor(segundos / 60)).padStart(2, "0") +
        ":" +
        String(segundos % 60).padStart(2, "0");

    return (
        <div
            role="status"
            aria-live="polite"
            aria-busy="true"
            style={{
                background: "#ffffff",
                border: "1px solid #f1d8b8",
                borderRadius: 14,
                padding: "28px 18px",
                margin: "14px 0",
                textAlign: "center"
            }}
        >
            <style>{`
                @keyframes kidyDataSpin {
                    to { transform: rotate(360deg); }
                }

                @keyframes kidyDataProgress {
                    0% { transform: translateX(-110%); }
                    100% { transform: translateX(350%); }
                }

                .kidy-data-spinner {
                    animation: kidyDataSpin 0.9s linear infinite;
                }

                .kidy-data-progress {
                    animation: kidyDataProgress 1.5s ease-in-out infinite;
                }

                @media (prefers-reduced-motion: reduce) {
                    .kidy-data-spinner,
                    .kidy-data-progress {
                        animation: none;
                    }
                }
            `}</style>

            <div style={{
                position: "relative",
                width: 76,
                height: 76,
                margin: "0 auto 15px"
            }}>
                <div
                    className="kidy-data-spinner"
                    style={{
                        position: "absolute",
                        inset: 0,
                        border: "6px solid #ffedd5",
                        borderTopColor: "#ed8500",
                        borderRightColor: "#ed8500",
                        borderRadius: "50%"
                    }}
                />

                <div style={{
                    position: "absolute",
                    inset: 0,
                    display: "grid",
                    placeItems: "center",
                    fontWeight: 900,
                    color: "#ed8500",
                    fontSize: 17
                }}>
                    KIDY
                </div>
            </div>

            <strong style={{
                display: "block",
                fontSize: 17,
                color: "#713c00"
            }}>
                Carregando dados
            </strong>

            <div style={{
                marginTop: 7,
                color: "#78634e",
                fontSize: 13
            }}>
                {mensagem}
            </div>

            <div style={{
                maxWidth: 360,
                margin: "18px auto 10px",
                height: 6,
                background: "#ffedd5",
                borderRadius: 10,
                overflow: "hidden"
            }}>
                <div
                    className="kidy-data-progress"
                    style={{
                        width: "30%",
                        height: "100%",
                        background: "#ed8500",
                        borderRadius: 10
                    }}
                />
            </div>

            <div style={{
                color: "#78634e",
                fontSize: 12,
                fontVariantNumeric: "tabular-nums"
            }}>
                Tempo decorrido: {tempo}
            </div>

            {segundos >= 15 && (
                <div style={{
                    marginTop: 12,
                    color: "#a16207",
                    fontSize: 12
                }}>
                    A consulta esta demorando mais que o habitual.
                </div>
            )}
        </div>
    );
}