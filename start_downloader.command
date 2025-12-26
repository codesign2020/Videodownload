#!/bin/bash
# Get the absolute path of the directory containing this script
DIR="$( cd "$( dirname "${BASH_SOURCE[0]}" )" && pwd )"

# Navigate to the project directory
cd "$DIR"

# Ensure PATH includes common locations for Homebrew and Node
export PATH=/usr/local/bin:/opt/homebrew/bin:$PATH

# Check if node_modules exists, if not install dependencies
if [ ! -d "node_modules" ]; then
    echo "Installing dependencies..."
    npm install
fi

# Open the browser to localhost:3000 after a slight delay
(sleep 2 && open "http://localhost:3000") &

# Start the server
echo "Starting Video Downloader Server..."
node server.js
