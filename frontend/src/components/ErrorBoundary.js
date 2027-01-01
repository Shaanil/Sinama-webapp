import React from "react";

class ErrorBoundary extends React.Component {
    constructor(props) {
        super(props);
        this.state = { hasError: false, error: null };
    }

    static getDerivedStateFromError(error) {
        return { hasError: true, error };
    }

    componentDidCatch(error, errorInfo) {
        console.error("ErrorBoundary caught an error", error, errorInfo);
    }

    render() {
        if (this.state.hasError) {
            return (
                <div style={{ padding: "2rem", textAlign: "center", color: "#fff" }}>
                    <h2>Something went wrong.</h2>
                    <p>We couldn’t load this page. Try again, or return to the home page.</p>
                    <button
                        onClick={() => this.setState({ hasError: false, error: null })}
                        style={{
                            marginTop: "1rem",
                            padding: "0.5rem 1rem",
                            background: "#e50914",
                            color: "#fff",
                            border: "none",
                            borderRadius: "4px",
                            cursor: "pointer"
                        }}
                    >
                        Try Again
                    </button>
                    <button
                        onClick={() => { window.location.href = "/"; }}
                        style={{ marginTop: "1rem", marginLeft: "0.75rem", padding: "0.5rem 1rem", background: "transparent", color: "#fff", border: "1px solid #777", borderRadius: "4px", cursor: "pointer" }}
                    >
                        Go Home
                    </button>
                </div>
            );
        }

        return this.props.children;
    }
}

export default ErrorBoundary;
